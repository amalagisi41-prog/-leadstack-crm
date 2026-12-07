import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SubAccountManageDialog } from "./sub-account-manage-dialog";
import type { SubAccountDoc } from "@/types";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function workspace(id: string, enabled: boolean): SubAccountDoc {
  return {
    id,
    name: "Example Realty",
    timezone: "America/New_York",
    websiteStudioEnabledByAgency: enabled,
    directMailEnabledByAgency: enabled,
  } as SubAccountDoc;
}

function setup() {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
    ok: true,
    json: async () => ({ ok: true, metaConfigured: true }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("feature dialog workspace changes", () => {
  it("loads Website Studio and Direct Mail when the selected workspace arrives", async () => {
    setup();
    const props = { open: false, subAccount: null, onOpenChange: vi.fn() };
    const { rerender } = render(<SubAccountManageDialog {...props} />);
    rerender(<SubAccountManageDialog {...props} open subAccount={workspace("example", true)} />);

    expect(await screen.findByRole("checkbox", { name: /^AI Website Studio/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^Direct Mail/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    rerender(<SubAccountManageDialog {...props} open subAccount={workspace("another", false)} />);
    expect(screen.getByRole("checkbox", { name: /^AI Website Studio/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^Direct Mail/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("saves only the changed feature and reloads persisted values on reopening", async () => {
    const fetchMock = setup();
    const onOpenChange = vi.fn();
    const { rerender } = render(<SubAccountManageDialog open={false} subAccount={null} onOpenChange={onOpenChange} />);
    const account = { ...workspace("example", true), directMailEnabledByAgency: false };
    rerender(<SubAccountManageDialog open subAccount={account} onOpenChange={onOpenChange} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /^Direct Mail/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("region", { name: "Review changes" })).toHaveTextContent("• direct mail on");
    fireEvent.click(screen.getByRole("button", { name: "Confirm save" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const saveCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/feature-gates"));
    expect(saveCall).toBeDefined();
    expect(JSON.parse((saveCall![1] as RequestInit).body as string)).toEqual({ directMailEnabled: true });

    rerender(<SubAccountManageDialog open={false} subAccount={account} onOpenChange={onOpenChange} />);
    const saved = { ...account, directMailEnabledByAgency: true };
    rerender(<SubAccountManageDialog open subAccount={saved} onOpenChange={onOpenChange} />);
    expect(screen.getByRole("checkbox", { name: /^AI Website Studio/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^Direct Mail/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("Prompt 63: never uses the native confirm; Meta inbox saves through the in-dialog review", async () => {
    const fetchMock = setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const onOpenChange = vi.fn();
    render(<SubAccountManageDialog open subAccount={workspace("cpg", false)} onOpenChange={onOpenChange} />);
    const box = await screen.findByRole("checkbox", { name: /^Facebook \+ Instagram inbox/ });
    await waitFor(() => expect(box).toBeEnabled());
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("region", { name: "Review changes" })).toHaveTextContent("• Meta inbox on");
    fireEvent.click(screen.getByRole("button", { name: "Confirm save" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/cpg/feature-gates"));
    expect(JSON.parse((call![1] as RequestInit).body as string)).toEqual({ metaInboxEnabled: true });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("Prompt 63: Back at review sends nothing, keeps the change, and says so", async () => {
    const fetchMock = setup();
    render(<SubAccountManageDialog open subAccount={workspace("cpg", false)} onOpenChange={vi.fn()} />);
    const box = await screen.findByRole("checkbox", { name: /^Direct Mail/ });
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("region", { name: "Review changes" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Save cancelled — your changes are still here.");
    expect(screen.getByRole("checkbox", { name: /^Direct Mail/ })).toBeChecked();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/feature-gates"))).toBe(false);
  });
});
