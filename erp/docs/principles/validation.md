# Design and implementation validation

Cross-check the design against actual use cases. Record evidence that others can locate and the current conclusion. Keep a check open while any item remains unchecked or a material conflict remains unresolved. No separate approval file is required.

- **02** Check that every use case identifies the actor, preconditions, outcome, and failure behavior.
- **05** Review 00–05 for consistency across roles, objects, use cases, Actions, permissions, routes, pages, and error states. Check the actual triggers for tasks outside the UI. Record the conclusion at the end of 05.
- **06** Use simulated data to verify core flows, feedback, permission states, and target screen sizes in the offline prototype. Disclose any gaps in verification. Obtain explicit human approval of the current prototype before entering 07. Seek fresh approval after material changes to the experience.
- **08** Review 00–08 and the actual prototype. Map each use case to its entry point, Actions, functions, models, indexes, transactions, authorization, modules, type generation, and acceptance criteria. Record the conclusion at the end of 08 before planning 09.

## Implementation acceptance

Make the completion criteria in 09 actionable. For each plan, identify affected paths, the execution environment, initial data, actions to perform, and verifiable outcomes. Consult the [backend principles](arcubase.md) and relevant scenarios in 02, 03, 06, and 07.

- Check changes of identity, record ownership, field visibility, direct calls, and state conflicts. Verify the resulting data and external effects after a denied operation.
- For concurrent or repeated submissions, verify the final data and count the side effects. For external services, check partial success, timeouts, retries, and recovery.
- Verify generated function references, type checks, frontend and backend builds, list and subscription feedback, and key interactions at the screen sizes covered by the approved prototype.
- Record what actually ran and any remaining limitations. Tests with simulated data establish only the behavior of the prototype. Never mark an unperformed check as passed.
