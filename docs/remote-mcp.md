# Connect a remote agent

The editor and MCP have different listeners:

| Service | Default binding | Access |
| --- | --- | --- |
| Editor | `127.0.0.1:4310` | Local browser only |
| Remote MCP | HTTPS port `4311`, path `/mcp` | Allowed client network + trusted certificate + bearer token |

The remote listener serves **only MCP**, never the editor, its `/api` routes, or image files. It exposes the same seven tools as stdio, including document creation/editing and comments. One token grants access to **all papers and evidence in the selected workspace**, including documents added later. There are no per-document permissions or per-agent identities yet. Review-only behavior is an agent instruction, not an enforced scope on this authoring token.

This is stateless Streamable HTTP using the installed MCP v1 SDK and JSON responses. It is intended for native clients that support custom Authorization headers. It does not implement OAuth discovery or browser sign-in, so OAuth-only connectors cannot use it directly. See the [official SDK transport guidance](https://ts.sdk.modelcontextprotocol.io/server).

## Set up on the host

From the repository directory:

```sh
npm run mcp:setup
npm run mcp:http
```

Setup generates a 256-bit random token and a self-signed TLS certificate, with the current LAN IPv4 addresses and host name in its subject alternative names. Files live in `.margin/remote/` and are ignored by Git. Setup prints the endpoint and file paths, **never the token**. The token and private key are owner-readable only. Existing credentials are preserved unless rotation or renewal is requested.

The generated `config.json` restricts clients to loopback and detected LAN networks. Native socket addresses are checked; forwarded-address headers are not trusted. Adjust `allowedClientCidrs` to the exact remote machine (`/32` for IPv4) or your private VPN network when appropriate. `allowedHosts` must contain the requested hostname/IP with port. Browser Origins are denied by default. Wildcard hosts/origins are rejected. TLS is mandatory; the server has no plaintext mode.

Set `MARGIN_DATA_DIR` consistently on the editor, setup script, and MCP processes if you relocate the workspace. Set `MARGIN_MCP_NAME` and `MARGIN_MCP_PORT` before first setup to choose the endpoint name/port. Configuration can be selected with `MARGIN_MCP_CONFIG` on server startup.

The app is not automatically installed as a background service. Both servers stop when their processes stop. The Mac must be awake and reachable. LAN addresses do not work across the public internet without routing or a VPN; no router forwarding, public tunnel, firewall rule, or SSH setting is changed by setup.

## Connect from another computer

1. Transfer `server-cert.pem` (the **public certificate**) and the token securely to the intended agent machine. **Never transfer `server-key.pem`.** Keep the token in its credential store or an owner-readable file.
2. Trust the public certificate in that MCP client's TLS configuration. For a Node-based client, start it with `NODE_EXTRA_CA_CERTS=/absolute/path/to/server-cert.pem`. Keep normal TLS and hostname verification enabled.
3. Use the printed HTTPS endpoint and send `Authorization: Bearer YOUR_TOKEN` on **every request**. The client machine must match `allowedClientCidrs`.

Typical client configuration (the precise schema depends on the client):

```json
{
  "mcpServers": {
    "margin": {
      "type": "http",
      "url": "https://YOUR_MAC_LAN_IP:4311/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

Keep real tokens out of checked-in configuration and command-line arguments. The generated certificate is self-signed, so certificate trust is a required setup step—not an error to bypass. You can replace the certificate/key paths with certificates from your own CA; their names must match the endpoint.

## Verify with the included client

On another computer, clone this repository, run `npm ci`, and use the securely transferred files:

```sh
NODE_EXTRA_CA_CERTS=/absolute/path/to/server-cert.pem \
MARGIN_MCP_TOKEN_FILE=/absolute/path/to/token \
MARGIN_MCP_URL=https://YOUR_MAC_LAN_IP:4311/mcp \
npm run mcp:check
```

This performs a real MCP initialize handshake, lists tools, and lists documents without modifying them. It prints only tool names and document count, not token values or paper contents. To test on the host itself, use `https://127.0.0.1:4311/mcp` and the files in `.margin/remote/`.

## Revoke access and renew the certificate

```sh
npm run mcp:setup -- --rotate-token
```

Rotation invalidates the old token on the next request without restarting the listener. Existing requests already being processed may finish. Give the new token only to agents that should retain access. To stop all access, stop the MCP process.

```sh
npm run mcp:setup -- --renew-cert
```

Renew after the host's IP/name changes or before certificate expiry (365 days). This preserves the token, regenerates the certificate/key and network configuration, and requires restarting the server and distributing the new public certificate. Review the resulting allowed networks before restarting.

## Verification coverage

`npm test` runs actual SDK clients against an isolated HTTPS test workspace. It checks concurrent creation, editing, stale-write rejection, comments, rejection of missing/wrong tokens, token rotation, certificate trust, Host/Origin checks, payload limits, and the absence of editor/file routes. Tests use generated certificates and temporary data; they do not publish real papers or change host network settings.
