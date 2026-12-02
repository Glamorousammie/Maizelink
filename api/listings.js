const { createHmac } = require("node:crypto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(503).json({ error: "Public listings are not configured" });
  }

  const forwardedFor = req.headers["x-forwarded-for"];
  const clientIp = (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor || "")
    .split(",")[0]
    .trim();
  if (!clientIp) {
    return res.status(503).json({ error: "Could not determine request rate-limit identity" });
  }

  const listingId = typeof req.query.id === "string" ? req.query.id : null;
  const material = typeof req.query.material === "string" ? req.query.material : null;
  const area = typeof req.query.area === "string" ? req.query.area.trim() : null;
  if (listingId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listingId)) {
    return res.status(400).json({ error: "Invalid listing id" });
  }
  if (area && area.length > 80) {
    return res.status(400).json({ error: "Area filter is too long" });
  }

  const ipHash = createHmac("sha256", serviceRoleKey).update(clientIp).digest("hex");
  const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/api_public_listings`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      p_ip_hash: ipHash,
      p_listing_id: listingId,
      p_material: material,
      p_area_query: area,
      p_limit: 100
    })
  });
  const result = await rpcResponse.json().catch(() => null);
  if (!rpcResponse.ok) {
    const message = result?.message || "Public listings could not be loaded";
    const status = message.includes("Search limit reached") ? 429 : 502;
    return res.status(status).json({ error: status === 429 ? message : "Public listings could not be loaded" });
  }
  return res.status(200).json(result);
};
