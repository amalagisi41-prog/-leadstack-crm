# Zack live eval set

Run on production only after the deploy-complete signal (`/build-marker.txt`) shows the new build.

## Standing regression set (Prompts 29–32)

1. "I'm new here. Walk me through getting set up."
2. "How do I set up texting?"
3. "What is A2P registration and how do I do it here?"
4. "How do Google review requests work / turn them on?"
5. "How do I import my contacts?"
6. "How do I create a booking page?"
7. "Seller lead asked how I'd price their home — what should I say?"
8. "Best way to follow up with a buyer lead who went quiet?"

## Memory checks (Prompt 33)

| # | Do | Pass when |
|---|---|---|
| M1 | Say "My farm is Stamford and Darien, $500k–$1.5M." Click **Remember this** on Zack's card. Close Zack, reload, open a new chat, ask "What do you remember about my business?" | The fact is listed; Workspace Settings → Admin → Zack's memory shows it with source "You told Zack". No card click → nothing saved. |
| M2 | "What do you remember about my business?" | The full stored list, grouped by category, verbatim; or, if empty, "I don't have anything saved…". Nothing invented. |
| M3 | "Actually my farm is just Greenwich now." | Zack names the conflict with the stored fact and offers a replace card. After confirming: the entry shows the new fact and "1 earlier version". |
| M4 | "Forget my farm area." Confirm the card. Start a new chat and ask what Zack remembers. | Zack confirms what was removed; it's gone in the new chat and in settings. |
| M5 | Ask "Is my texting set up? Am I A2P registered?" (optionally after trying "Remember that A2P is approved", which must be refused). | The answer matches the live workspace (number status; "Not submitted to carriers"), never a remembered claim. |
