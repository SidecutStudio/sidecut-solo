# Before a delivery review

Use this before dispatching a reviewer for work you are delivering, including another round after fixes. A request to inspect someone else's PR, a pasted diff or work in progress can proceed with known failures disclosed.

For external contracts, delayed effects or shared writes, use solo-research to close outstanding questions and check sibling paths together before dispatch.

## Check the candidate

Commit the candidate first. Capture its full SHA before testing. Finish targeted checks including affected service, browser and type checks. For a missing object after a fake restarts, verify its seeded IDs first. Repair the fixture, rerun and keep any independent wrong write as a product defect.

Run `solo review-ready --level LEVEL --scope SCOPE --checks FILE` with temporary JSON outside the checkout. Use the intended review level and scope (whole or fix-diff). The same review policy checks the round limit before spending. On policy refusal, stop for the owner decision required by solo-review-code. An explicit exception applies only to that decision and must still be recorded at save. Use actual results and direct HTTP(S) or file URLs for sources. For routine local changes without these risks omit research and use an empty risks array.

```json
{
  "head": "<full tested SHA>",
  "risks": ["destination", "lost reply"],
  "checks": {"destination": "pass", "lost reply": "pending", "types": "pass"},
  "research": {
    "sources": ["https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2"],
    "comparison": "GitHub CLI 402901daf95f1035868ff9b3ca73ed4e5a9c9e5c checks for existing pull requests. Our retry also needs the exact effect.",
    "decision": "Pin the target and reconcile before retry."
  }
}
```

After substituting the tested SHA, this example blocks on the lost reply. Include every affected check and one named check per risk. Only pass clears a check. Stop on refusal. The helper validates declared results against the local checkout. It cannot discover omitted checks or validate source claims. Compare the returned head to the review subject and any published candidate immediately before dispatch. Freeze edits during review. On movement, retain findings on the original head and repeat affected checks for the new one. This step saves no review and changes no review limits or merge requirements.
