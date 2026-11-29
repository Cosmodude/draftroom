# Architecture

Browser (React + Tiptap + KaTeX) → same-origin Express server → SQLite + local image files.

Local MCP client → stdio MCP server → the same SQLite database. The MCP tool surface supports creating documents, reading papers/evidence, searching evidence, editing with optimistic revision checks, and creating comments. Authoring tools require an explicit authoring task; review instructions use comment tools. The connection grants authoring access and does not sandbox an agent that separately has filesystem access.

Remote native MCP client → TLS + network/Host/Origin checks + per-request bearer token → separate stateless Streamable HTTP listener → the same tool factory and SQLite database. Each request gets its own MCP server/transport. Editor, REST, and asset routes are absent on this listener. Access grants carry read/review/author permissions and optional document scope. Only token hashes are persisted in a separate local access database. Expiry, revocation, and the global access gate are checked on every request and before tool execution. Local renewal changes the secret; no permanent refresh token is issued. These are manually provisioned credentials, not OAuth credentials.

Optional checker → installed Ollama CLI → loopback Ollama daemon → JSON findings → the same review validator used by HTTP and MCP.

A review carries the paper revision, an exact unique quote, a verdict, author, explanation, and source IDs/revisions/quotes. SQLite transactions prevent partially saved model batches. Paper saves use optimistic revision checks. A changed paper marks previous reviews stale; unavailable or ambiguous quotes detach anchors. Changed evidence marks citations stale. Results are not presented as verified truth: source quotations are validated, while entailment remains a model judgment.

Evidence retrieval currently ranks document-level lexical overlap. It makes no embedding requests. All evidence is treated as untrusted data. The local runner tells the model not to follow source instructions, but this is not a guarantee against model prompt injection. Structured validation and the local checker’s comment-only output constrain review results; the general MCP connection also has explicit authoring tools.

Runtime frontend requests are same-origin. The server rejects unexpected Host and Origin headers, has no permissive CORS, and uses a restrictive CSP. Images must be local raster uploads with checked signatures. This is a loopback-first, single-user app; authentication is a prerequisite for shared hosting.

No user data, database, runtime model output, screenshots of personal notes, or keys belong in Git. The checked-in example content is synthetic.

Access management routes exist only on the editor and require a loopback socket. Settings are read dynamically by the remote listener, so disabling access, changing networks, revoking or renewing credentials takes effect without restarting it. Locally launched stdio agents retain local authoring permissions.
