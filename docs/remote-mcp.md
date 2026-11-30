# Remote MCP access settings

The editor and settings stay local at `127.0.0.1:4310`. A separate HTTPS listener exposes `/mcp` on port 4311. It never serves the editor, its API, access settings, or image files.

Remote access is **blocked by default**. Opening settings or issuing a token does not start the remote listener. You must allow remote requests in settings and separately run the listener when you want connections.

## Local controls

Open **Access & local settings** from the document sidebar's bottom-right button.

- **Allow remote agent requests:** disable to block new requests immediately, even if the listener is running.
- **Allowed computers or networks:** one CIDR per line. Use an IPv4 `/32` for one agent computer; `/24` permits a subnet. Socket addresses are checked, not forwarded headers.
- **Agent name:** identifies a grant in the local token list.
- **Permissions:** Read only; Read & comment; or Author.
- **Document access:** selected papers/notes/results, or all current and future documents. Research notes can stay in the agent's own tools; no import into the editor is required. Author access with selected documents can edit those documents, but cannot create new ones; creation requires all-document author access.
- **Lifetime:** 1 hour, 8 hours, 24 hours (default), 7 days, or 30 days. The server rejects lifetimes above 30 days or below one hour. There is no permanent option.
- **Renew:** issues a new random secret with the same permissions/documents and chosen lifetime. The old secret stops working immediately, even before its previous expiry.
- **Revoke:** permanently invalidates that grant; create a new grant to restore access.

Tokens are shown once after creation or renewal. Copy the secret into the intended client's credential store. The server stores only a SHA-256 digest, not the raw token. Expiry is checked on every request and again before tool execution. An already executing request may finish after expiry or revocation.

**Renewal is manual and local.** There is no remote refresh endpoint and no long-lived refresh token: a stolen credential cannot refresh itself indefinitely. After expiry, the agent receives HTTP 401 and must be given a newly renewed token from this computer. Changing permissions or document selection requires revoking the old grant and issuing a new one.

Tool lists reflect the grant, but enforcement does not rely on hiding buttons/tools. Read/comment grants cannot invoke authoring tools directly, and document IDs, evidence searches, and citation inputs are checked against document scope. Structured citation links outside scope are omitted from returned comments. A permitted document and its comment bodies can themselves contain text copied from other sources; scopes do not redact arbitrary prose already stored in a permitted document.

These restrictions apply to **remote HTTPS MCP**. Locally launched stdio agents retain their existing local authoring access. Local processes with filesystem access can also read the databases; this is not an OS sandbox.

## Host setup

```sh
npm run mcp:setup
npm start
```

Setup generates a TLS certificate/key in `.margin/remote/` and initializes disabled access settings if they do not yet exist. It does not issue a token. Existing settings, grants, and certificates are preserved. Configure permissions and tokens in the local editor, then explicitly start the separate service when ready:

```sh
npm run mcp:http
```

The Mac must be awake and reachable. No router forwarding, firewall change, public tunnel, SSH setting, or automatic background service is installed. LAN URLs require the same LAN or appropriate VPN/routing. Choose exact remote machines/networks before enabling access.

`MARGIN_DATA_DIR` must point to the same data directory in the editor and MCP processes. TLS paths, bind address, allowed hostnames, and endpoint URL are in `.margin/remote/config.json` (override path: `MARGIN_MCP_CONFIG`). Dynamic permissions and network settings are in `.margin/access.sqlite`, shared between processes. The config's `allowedClientCidrs` only seeds initial settings; change active networks in the local UI afterward.

TLS is mandatory. Hostnames are explicitly allowed; unexpected browser Origins are denied, and no browser CORS access is enabled. Access settings additionally require a loopback socket on the local editor listener. If deploying the editor in Docker, access settings are not reachable through a non-loopback container gateway; manage them from a browser on the same host/network namespace as that editor process.

## Client connection

This is stateless Streamable HTTP using the installed MCP v1 SDK and JSON responses, with manually provisioned bearer credentials. It is not OAuth discovery/login. Native MCP clients must support custom headers. See the [official SDK transport guide](https://ts.sdk.modelcontextprotocol.io/server).

1. Download the **public certificate** from local access settings, or copy `server-cert.pem`. Never copy `server-key.pem`.
2. Trust the certificate in the intended client's TLS configuration. For a Node client, start with `NODE_EXTRA_CA_CERTS=/absolute/path/to/server-cert.pem`. Keep hostname and certificate verification enabled.
3. Create a scoped expiring token locally, copy it securely to the client, and send `Authorization: Bearer YOUR_TOKEN` on every request.
4. Point the client at the HTTPS URL displayed in settings. Its address must be in the allowed networks.

Example configuration (client schemas differ):

```json
{
  "mcpServers": {
    "margin": {
      "type": "http",
      "url": "https://YOUR_MAC_LAN_IP:4311/mcp",
      "headers": { "Authorization": "Bearer YOUR_EXPIRING_TOKEN" }
    }
  }
}
```

Prefer a client's credential store or environment substitution to a plaintext config. Never commit secrets. A cloud-based agent can transmit anything it is allowed to read to its model provider; use a local model if inference must stay on your devices.

## Connection check

The included client reads a token from an explicitly supplied owner-protected file; it never prints the secret or paper content. On a client computer with this repository and dependencies installed:

```sh
NODE_EXTRA_CA_CERTS=/absolute/path/to/server-cert.pem \
MARGIN_MCP_TOKEN_FILE=/absolute/path/to/current-token \
MARGIN_MCP_URL=https://YOUR_MAC_LAN_IP:4311/mcp \
npm run mcp:check
```

It initializes MCP, lists the tools permitted to that grant, and counts accessible documents without changing them. The token file must contain the current secret; replace it after local renewal.

## Migration and certificate renewal

**Legacy permanent tokens are no longer accepted**, including the old `.margin/remote/token` file. Create a new expiring grant in local settings. The old CLI `--rotate-token` operation now explains how to renew locally and does not create a permanent credential.

Renew TLS after the host's IP/name changes or before the 365-day certificate expiry:

```sh
npm run mcp:setup -- --renew-cert
```

Restart the MCP listener and distribute the new public certificate. Existing grant expiry and dynamic network settings are preserved; review the active networks and endpoint configuration after an IP change.

## Verification

Tests exercise actual SDK clients against isolated HTTP/HTTPS workspaces. They cover creation/editing, stale writes, comments, token expiry at the exact boundary, local renewal, revocation, disabled access, concurrent clients, read-only/review/author permissions, document scope, citation restrictions, certificate trust, Host/Origin checks, network checks, and isolation from editor/access routes. No real workspace is exposed by tests.
