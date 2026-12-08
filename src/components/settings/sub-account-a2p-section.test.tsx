import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const state = vi.hoisted(() => ({
  subAccount: {
    twilioConfig: { enabled: true, fromNumber: "+15550000000" },
    a2pRegistration: {
      wizardStep: 2,
      entityType: "llc",
      einDocument: {
        name: "cp575-upload-test.pdf",
        path: "a2p/sa1/ein-letter-test.pdf",
        contentType: "application/pdf",
        size: 128,
      },
    },
  },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/context/sub-account-context", () => ({
  useSubAccount: () => ({
    subAccountId: "sa1",
    subAccount: state.subAccount,
    isAdmin: true,
    saPath: (path: string) => `/sa/sa1${path}`,
  }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: React.PropsWithChildren<{ href: string }>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import { SubAccountA2pSection } from "./sub-account-a2p-section";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  state.subAccount = {
    twilioConfig: { enabled: true, fromNumber: "+15550000000" },
    a2pRegistration: {
      wizardStep: 2,
      entityType: "llc",
      einDocument: {
        name: "cp575-upload-test.pdf",
        path: "a2p/sa1/ein-letter-test.pdf",
        contentType: "application/pdf",
        size: 128,
      },
    },
  };
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("A2P EIN letter removal", () => {
  it("requires an in-app confirmation and leaves the file untouched when canceled", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ profile: { businessLegalName: "Test Realty" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SubAccountA2pSection />);

    await user.click(await screen.findByRole("button", { name: "Remove file" }));
    expect(await screen.findByRole("dialog", { name: "Remove the EIN letter?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep file" }));

    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/sub-accounts/sa1/a2p-registration/document",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getByText("Uploaded: cp575-upload-test.pdf")).toBeInTheDocument();
  });

  it("deletes the stored file through the workspace endpoint and updates the UI", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ profile: { businessLegalName: "Test Realty" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SubAccountA2pSection />);

    await user.click(await screen.findByRole("button", { name: "Remove file" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove the EIN letter?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/sub-accounts/sa1/a2p-registration/document",
      expect.objectContaining({ method: "DELETE" }),
    ));
    expect(await screen.findByText("Upload file")).toBeInTheDocument();
    expect(screen.queryByText("Uploaded: cp575-upload-test.pdf")).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("EIN letter removed.");
  });

  it("keeps the attachment visible and reports a deletion failure", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ profile: { businessLegalName: "Test Realty" } }))
      .mockResolvedValueOnce(jsonResponse({ error: "The stored EIN letter could not be deleted. Try again." }, 502));
    vi.stubGlobal("fetch", fetchMock);
    render(<SubAccountA2pSection />);

    await user.click(await screen.findByRole("button", { name: "Remove file" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove the EIN letter?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The stored EIN letter could not be deleted. Try again."));
    expect(screen.getByText("Uploaded: cp575-upload-test.pdf")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Remove the EIN letter?" })).toBeInTheDocument();
  });
});
