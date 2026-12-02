module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (req.headers.origin && req.headers.host) {
    let originHost;
    try {
      originHost = new URL(req.headers.origin).host;
    } catch {
      return res.status(403).json({ error: "Invalid request origin" });
    }
    if (originHost !== req.headers.host) {
      return res.status(403).json({ error: "Cross-origin request rejected" });
    }
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return res.status(503).json({ error: "Account deletion is not configured" });
  }

  const authorization = req.headers.authorization || "";
  if (!authorization.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Sign in is required" });
  }

  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: anonKey,
      Authorization: authorization
    }
  });
  if (!userResponse.ok) {
    return res.status(401).json({ error: "Your session is invalid or expired" });
  }

  const user = await userResponse.json();
  if (!user.id) {
    return res.status(401).json({ error: "Could not verify the signed-in user" });
  }

  const deleteResponse = await fetch(
    `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`,
    {
      method: "DELETE",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`
      }
    }
  );
  if (!deleteResponse.ok) {
    return res.status(502).json({ error: "Account deletion failed; contact support" });
  }

  return res.status(200).json({ deleted: true });
};
