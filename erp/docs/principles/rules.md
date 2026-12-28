# System design and engineering rules

Use Arcubase as the default application backend and organize the design around business Actions. Keep the scope aligned with the user's request.

## Design decisions

Record current decisions and their rationale. The user decides product scope, business rules, and externally visible behavior. Use the project's terminology. Compare options through the same scenario, explain outcomes, benefits, costs, and impact, and justify your recommendation. Resolve open questions in conversation before recording them as requirements.

Provide verifiable references for existing rules, code behavior, external documentation, and measurements. If the source is unclear, state the limitation and avoid guessing.

Base the design on this project's conversations and materials. Examples alone do not establish requirements.

## Frontend and backend

Use React, TypeScript, official shadcn/ui components, and Tailwind CSS. Prefer installed official components and preserve their accessibility behavior. Prepare dependencies for additional prototype components in an isolated build environment. Preserve the approved prototype experience. The production frontend uses function references generated for the current project, following the [Arcubase principles](arcubase.md).

Do not change project dependencies or deploy during design. Use fictional example data and keep real credentials out of design artifacts and logs. Enforce business restrictions on the server and present the results in the UI.
