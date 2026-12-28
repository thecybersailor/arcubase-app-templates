# Design document sequence and completion criteria

Start with business goals and produce the following documents in `docs/design/`, one step at a time. `00` refers to `docs/principles/` and any existing `docs/design/00*.md`. No extra file is needed.

| File | Questions the document should answer |
| --- | --- |
| `01-concept.md` | Who wants to achieve what? How do the objects relate? Which responsibilities belong to external systems? |
| `02-use-cases.md` | Who performs each Action? What counts as success? How are failures handled? |
| `03-security-privacy.md` | Which identities can perform which Actions on which objects? What fields can they see? Which outcomes need an audit trail? |
| `04-site-architecture.md` | How does each role start a task, locate an object, and navigate back? What triggers use cases outside the UI? |
| `05-page-layout.md` | What data, operations, and feedback does each page provide? Are 00–05 consistent? |
| `06-style-and-prototype.md` | Can users complete the core flows offline in `prototype/index.html`? Has a human explicitly approved the current version in conversation? |
| `07-arcubase-actions.md` | Which functions, data, indexes, permissions, transactions, and external effects correspond to each business Action? |
| `08-tech-stack-and-directory.md` | How do modules, selected resources, type generation, and target environments support the Actions and prototype? Are 00–08 consistent with the actual prototype? |
| `09-implementation-roadmap.md` | How can the work be split into deliverables that can be implemented and verified in dependency order? |

Apply the relevant [validation rules](validation.md) to the contents of each document. When a decision changes, recheck dependent use cases, the prototype, and affected designs. Preserve human edits to the prototype even when older descriptions differ. Use the [design decision rules](rules.md) to distinguish user requirements from technical choices.
