// MCP connector for Claude: https://<site>/mcp/<HUB_MCP_KEY>
import { handleMcp } from "../../lib/mcp.mjs";
export default async (req) => handleMcp(req);
export const config = { path: ["/mcp", "/mcp/*"] };
