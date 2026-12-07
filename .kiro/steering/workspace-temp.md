---
inclusion: always
---

# Temporary Files & Shell Commands

- Never run `cd /tmp` or store temporary files outside the workspace root.
- When downloading API docs, specs, or temporary files, save them inside `./.tmp/` within the workspace directory.
- Prefer using the `web_fetch` tool over `curl` when reading documentation or web pages.
