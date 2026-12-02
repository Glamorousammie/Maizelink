const MATERIALS = [
  "Stalks",
  "Leaves / stover",
  "Husks",
  "Cobs",
  "Damaged grain",
  "Other"
];

const UNITS = ["bags", "kg", "tonnes", "bundles", "truck loads"];
const SUPABASE_AUTH_OPTIONS = {
  auth: {
    flowType: "pkce",
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true
  }
};

const state = {
  supabase: null,
  session: null,
  user: null,
  profile: null,
  listings: []
};

const app = document.querySelector("#app");
const toast = document.querySelector("#toast");
const authDialog = document.querySelector("#authDialog");
const accountDialog = document.querySelector("#accountDialog");
const reportDialog = document.querySelector("#reportDialog");

document.querySelector("#accountButton").addEventListener("click", openAccount);
document.querySelector("#closeAuth").addEventListener("click", () => authDialog.close());
document.querySelector("#authForm").addEventListener("submit", sendSignInLink);
document.querySelector("#closeAccount").addEventListener("click", () => accountDialog.close());
document.querySelector("#accountForm").addEventListener("submit", event => {
  runSafely(() => saveProfile(event), "Profile could not be saved");
});
document.querySelector("#signOutButton").addEventListener("click", () => {
  runSafely(signOut, "Could not sign out");
});
document.querySelector("#deleteAccount").addEventListener("click", () => {
  runSafely(deleteAccount, "Account deletion failed");
});
document.querySelector("#closeReport").addEventListener("click", () => reportDialog.close());
document.querySelector("#reportForm").addEventListener("submit", event => {
  runSafely(() => submitReport(event), "Report could not be submitted");
});
window.addEventListener("hashchange", () => runSafely(render, "Page could not be loaded"));
window.addEventListener("offline", updateConnectivity);
window.addEventListener("online", updateConnectivity);

void initialize();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      toastMessage("Offline support could not be enabled on this device");
    });
  });
}

async function initialize() {
  try {
    const configResponse = await fetch("/api/config", { cache: "no-store" });
    const config = await configResponse.json();
    if (!configResponse.ok) throw new Error(config.error || "Supabase configuration is missing");
    if (!window.supabase?.createClient) {
      throw new Error("Supabase client library did not load");
    }

    state.supabase = window.supabase.createClient(
      config.supabaseUrl,
      config.anonKey,
      SUPABASE_AUTH_OPTIONS
    );

    const { data, error } = await state.supabase.auth.getSession();
    if (error) throw error;
    await applySession(data.session);
    state.supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        void applySession(session).then(() => render()).catch(error => showError(error, "Could not load your account"));
      }, 0);
    });
    await render();
  } catch (error) {
    app.innerHTML = `
      <section class="empty">
        <h1>MaizeLink setup required</h1>
        <p>${escapeHtml(error.message)}</p>
        <p>Configure <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> in Vercel, then redeploy.</p>
      </section>
    `;
  }
}

async function applySession(session) {
  state.session = session;
  state.user = session?.user || null;
  state.profile = null;
  document.querySelector("#accountButton").textContent = state.user ? "Account" : "Sign in";
  if (!state.user) return;

  const { data, error } = await state.supabase
    .from("profiles")
    .select("id, display_name, contact_method, contact_value, is_moderator")
    .eq("id", state.user.id)
    .maybeSingle();
  if (error) throw error;
  state.profile = data;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function toastMessage(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastMessage.timer);
  toastMessage.timer = window.setTimeout(() => toast.classList.remove("visible"), 3800);
}

function showError(error, action) {
  const message = error?.message || "Unexpected error";
  toastMessage(`${action}: ${message}`);
}

function runSafely(operation, action) {
  Promise.resolve().then(operation).catch(error => showError(error, action));
}

function requireSignIn(message = "Sign in to continue") {
  if (state.user) return true;
  toastMessage(message);
  authDialog.showModal();
  return false;
}

function openAccount() {
  if (!state.user) {
    authDialog.showModal();
    return;
  }
  const profile = state.profile || {};
  document.querySelector("#accountEmail").textContent = state.user.email || "";
  document.querySelector("#profileName").value = profile.display_name || "";
  document.querySelector("#contactMethod").value = profile.contact_method || "phone";
  document.querySelector("#contactValue").value = profile.contact_value || "";
  accountDialog.showModal();
}

async function sendSignInLink(event) {
  event.preventDefault();
  const email = document.querySelector("#authEmail").value.trim();
  const message = document.querySelector("#authMessage");
  const submitButton = event.currentTarget.querySelector('[type="submit"]');
  submitButton.disabled = true;
  message.textContent = "";
  try {
    const { error } = await state.supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin }
    });
    if (error) throw error;
    message.textContent = "Check your email for a secure sign-in link. You can close this dialog.";
  } catch (error) {
    message.textContent = `Could not send the sign-in link: ${error.message}`;
  } finally {
    submitButton.disabled = false;
  }
}

async function signOut() {
  const { error } = await state.supabase.auth.signOut();
  if (error) {
    showError(error, "Could not sign out");
    return;
  }
  accountDialog.close();
  toastMessage("Signed out");
  await render();
}

async function saveProfile(event) {
  event.preventDefault();
  if (!requireSignIn()) return;

  const form = new FormData(event.currentTarget);
  const profile = {
    display_name: String(form.get("name") || "").trim(),
    contact_method: form.get("contactMethod"),
    contact_value: String(form.get("contactValue") || "").trim()
  };
  if (!profile.display_name || !profile.contact_value) {
    toastMessage("Enter a display name and contact details");
    return;
  }

  const { data, error } = await state.supabase
    .from("profiles")
    .update(profile)
    .eq("id", state.user.id)
    .select("id, display_name, contact_method, contact_value, is_moderator")
    .single();
  if (error) {
    showError(error, "Profile could not be saved");
    return;
  }
  state.profile = data;
  accountDialog.close();
  toastMessage("Profile saved");
  await render();
}

async function render() {
  updateConnectivity();
  const route = location.hash.replace(/^#/, "") || "/";
  try {
    if (route === "/") return renderHome();
    if (route === "/browse") return await renderBrowse();
    if (route === "/create") return await renderCreate();
    if (route === "/dashboard") return await renderDashboard();
    if (route === "/moderation") return await renderModeration();
    if (route.startsWith("/edit/")) {
      return await renderEdit(decodeURIComponent(route.split("/")[2]));
    }
    if (route.startsWith("/listing/")) {
      return await renderDetail(decodeURIComponent(route.split("/")[2]));
    }
    return renderHome();
  } catch (error) {
    renderErrorPage("Page could not be loaded", error.message);
  }
}

function renderHome() {
  app.innerHTML = `
    <section class="hero">
      <div>
        <p class="status">Pilot concept</p>
        <h1>Find nearby maize by-products.</h1>
        <p>MaizeLink helps farmers share available stalks, husks, cobs, stover, and damaged grain with nearby potential buyers.</p>
        <div class="actions">
          <a class="primary" href="#/create">Post material</a>
          <a class="secondary" href="#/browse">Browse listings</a>
        </div>
      </div>
      <aside class="hero-card">
        <h2>How it works</h2>
        <ol>
          <li>A supplier adds availability and an approximate area.</li>
          <li>A buyer finds relevant material.</li>
          <li>Both parties arrange price and pickup directly.</li>
        </ol>
        <p class="notice">MaizeLink does not process payments, verify quality, guarantee buyers, or arrange transport.</p>
      </aside>
    </section>
  `;
}

async function loadListings(filters = {}) {
  const params = new URLSearchParams();
  if (filters.material) params.set("material", filters.material);
  if (filters.area) params.set("area", filters.area);
  const response = await fetch(`/api/listings?${params.toString()}`, { cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Public listings could not be loaded");
  return result;
}

async function renderBrowse() {
  app.innerHTML = `
    <h1>Browse listings</h1>
    <div class="filters" role="search">
      <label>Material
        <select id="materialFilter">
          <option value="">All materials</option>
          ${MATERIALS.map(value => `<option>${escapeHtml(value)}</option>`).join("")}
        </select>
      </label>
      <label>Area
        <input id="areaFilter" placeholder="For example, Ile-Ife" maxlength="80">
      </label>
      <button id="applyFilters" class="primary" type="button">Apply filters</button>
    </div>
    <div id="listingGrid" class="listing-grid" aria-live="polite"></div>
  `;
  document.querySelector("#applyFilters").addEventListener("click", () => void applyFilters());
  document.querySelector("#areaFilter").addEventListener("keydown", event => {
    if (event.key === "Enter") void applyFilters();
  });
  await applyFilters();
}

async function applyFilters() {
  const grid = document.querySelector("#listingGrid");
  if (!grid) return;
  grid.innerHTML = `<p class="muted">Loading listings…</p>`;
  const material = document.querySelector("#materialFilter").value;
  const area = document.querySelector("#areaFilter").value.trim();
  try {
    const listings = await loadListings({ material, area });
    if (!listings.length) {
      grid.innerHTML = `
        <div class="empty">
          <h2>No matching listings</h2>
          <p>Try a broader area or choose a different material.</p>
          <button class="secondary" type="button" id="clearFilters">Clear filters</button>
        </div>
      `;
      document.querySelector("#clearFilters").addEventListener("click", () => {
        document.querySelector("#materialFilter").value = "";
        document.querySelector("#areaFilter").value = "";
        void applyFilters();
      });
      return;
    }
    grid.innerHTML = listings.map(renderListingCard).join("");
  } catch (error) {
    grid.innerHTML = `<div class="empty"><h2>Listings could not be loaded</h2><p>${escapeHtml(error.message)}</p><button class="secondary" id="retrySearch" type="button">Try again</button></div>`;
    document.querySelector("#retrySearch").addEventListener("click", () => void applyFilters());
  }
}

function renderListingCard(listing) {
  return `
    <article class="card listing-card">
      <span class="status">${escapeHtml(listing.status)}</span>
      <h2>${escapeHtml(listing.material)}</h2>
      <p><strong>${escapeHtml(listing.quantity)} ${escapeHtml(listing.unit)}</strong></p>
      <p class="meta">${escapeHtml(listing.area)} · ${escapeHtml(listing.availability)}</p>
      <p class="meta">${formatPrice(listing)}</p>
      <div class="spacer"></div>
      <a class="secondary" href="#/listing/${encodeURIComponent(listing.id)}">View listing</a>
    </article>
  `;
}

function formatPrice(listing) {
  if (listing.price_mode === "Fixed") return `₦${escapeHtml(listing.price)} · fixed`;
  return listing.price_mode === "No price" ? "No price listed" : "Price negotiable";
}

function renderSignInRequired(title, description) {
  app.innerHTML = `
    <div class="empty">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(description)}</p>
      <button class="primary" id="signInRequired" type="button">Sign in with email</button>
    </div>
  `;
  document.querySelector("#signInRequired").addEventListener("click", () => authDialog.showModal());
}

function renderCompleteProfileRequired() {
  app.innerHTML = `
    <div class="empty">
      <h1>Complete your profile first</h1>
      <p>Add a display name and contact method before publishing a listing.</p>
      <button class="primary" id="completeProfile" type="button">Set up profile</button>
    </div>
  `;
  document.querySelector("#completeProfile").addEventListener("click", openAccount);
}

async function renderCreate() {
  if (!state.user) return renderSignInRequired("Sign in to post material", "Your account keeps your listings and contact details private.");
  if (!state.profile?.display_name || !state.profile?.contact_value) return renderCompleteProfileRequired();
  app.innerHTML = `
    <h1>Post available material</h1>
    <p class="muted">Only publish information you are comfortable sharing publicly.</p>
    <div class="card">
      <form id="listingForm">
        <div class="form-grid">
          <label>By-product type *
            <select name="material" required>
              ${MATERIALS.map(value => `<option>${escapeHtml(value)}</option>`).join("")}
            </select>
          </label>
          <label>Approximate quantity *
            <input name="quantity" type="number" min="0.01" step="0.01" required>
          </label>
          <label>Unit *
            <select name="unit" required>
              ${UNITS.map(value => `<option>${escapeHtml(value)}</option>`).join("")}
            </select>
          </label>
          <label>Public area *
            <input name="area" required maxlength="80" placeholder="Town or area; do not enter your home address">
          </label>
          <label>Availability *
            <input name="availability" required maxlength="80" placeholder="Available now or this week">
          </label>
          <label>Price
            <select name="priceMode">
              <option>Negotiable</option>
              <option>Fixed</option>
              <option>No price</option>
            </select>
          </label>
          <label>Fixed price
            <input name="price" type="number" min="0" step="1" placeholder="Leave blank if not fixed">
          </label>
          <label>Description
            <textarea name="description" maxlength="500" placeholder="Collection terms, condition, or useful details"></textarea>
          </label>
        </div>
        <p class="notice">Price, pickup, and payment are arranged directly between the supplier and buyer.</p>
        <div class="actions">
          <button class="primary" type="submit">Publish listing</button>
          <a class="secondary" href="#/browse">Cancel</a>
        </div>
      </form>
    </div>
  `;
  void recordClientEvent("listing_started");
  document.querySelector("#listingForm").addEventListener("submit", event => {
    runSafely(() => publishListing(event), "Listing could not be published");
  });
}

async function publishListing(event) {
  event.preventDefault();
  if (!requireSignIn()) return;

  const form = new FormData(event.currentTarget);
  const quantity = Number(form.get("quantity"));
  const priceMode = form.get("priceMode");
  const priceText = String(form.get("price") || "").trim();
  if (!Number.isFinite(quantity) || quantity <= 0) {
    toastMessage("Enter a quantity greater than zero");
    return;
  }
  if (priceMode === "Fixed" && (!priceText || !Number.isFinite(Number(priceText)) || Number(priceText) < 0)) {
    toastMessage("Enter a valid fixed price or choose another price mode");
    return;
  }

  const listing = {
    owner_id: state.user.id,
    material: form.get("material"),
    quantity,
    unit: form.get("unit"),
    area: String(form.get("area") || "").trim(),
    availability: String(form.get("availability") || "").trim(),
    price_mode: priceMode,
    price: priceMode === "Fixed" ? Number(priceText) : null,
    description: String(form.get("description") || "").trim(),
    status: "available"
  };
  const { data, error } = await state.supabase
    .from("listings")
    .insert(listing)
    .select("id")
    .single();
  if (error) {
    showError(error, "Listing could not be published");
    return;
  }
  toastMessage("Listing published");
  location.hash = `/listing/${data.id}`;
}

async function loadListing(listingId) {
  if (state.user) {
    const { data, error } = await state.supabase
      .from("listings")
      .select("*")
      .eq("id", listingId)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }
  const params = new URLSearchParams({ id: listingId });
  const response = await fetch(`/api/listings?${params.toString()}`, { cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Listing could not be loaded");
  return result[0] || null;
}

async function renderEdit(listingId) {
  if (!requireSignIn("Sign in to edit your listing")) return;
  let listing;
  try {
    listing = await loadListing(listingId);
  } catch (error) {
    return renderErrorPage("Listing could not be loaded", error.message);
  }
  if (!listing || listing.owner_id !== state.user.id) {
    return renderErrorPage("Listing unavailable", "You can only edit a listing you own.");
  }

  app.innerHTML = `
    <h1>Edit listing</h1>
    <div class="card">
      <form id="editForm">
        <div class="form-grid">
          <label>By-product type *
            <select name="material" required>
              ${MATERIALS.map(value => `<option ${listing.material === value ? "selected" : ""}>${escapeHtml(value)}</option>`).join("")}
            </select>
          </label>
          <label>Approximate quantity *
            <input name="quantity" type="number" min="0.01" step="0.01" required value="${escapeHtml(listing.quantity)}">
          </label>
          <label>Unit *
            <select name="unit" required>
              ${UNITS.map(value => `<option ${listing.unit === value ? "selected" : ""}>${escapeHtml(value)}</option>`).join("")}
            </select>
          </label>
          <label>Public area *
            <input name="area" required maxlength="80" value="${escapeHtml(listing.area)}">
          </label>
          <label>Availability *
            <input name="availability" required maxlength="80" value="${escapeHtml(listing.availability)}">
          </label>
          <label>Price
            <select name="priceMode">
              ${["Negotiable", "Fixed", "No price"].map(value =>
                `<option ${listing.price_mode === value ? "selected" : ""}>${value}</option>`
              ).join("")}
            </select>
          </label>
          <label>Fixed price
            <input name="price" type="number" min="0" step="1" value="${escapeHtml(listing.price ?? "")}">
          </label>
          <label>Description
            <textarea name="description" maxlength="500">${escapeHtml(listing.description)}</textarea>
          </label>
        </div>
        <p class="notice">Price, pickup, and payment are arranged directly between the supplier and buyer.</p>
        <div class="actions">
          <button class="primary" type="submit">Save changes</button>
          <a class="secondary" href="#/listing/${encodeURIComponent(listing.id)}">Cancel</a>
        </div>
      </form>
    </div>
  `;
  document.querySelector("#editForm").addEventListener("submit", event => {
    runSafely(() => saveEdit(event, listing), "Listing could not be updated");
  });
}

async function saveEdit(event, listing) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const quantity = Number(form.get("quantity"));
  const priceMode = form.get("priceMode");
  const priceText = String(form.get("price") || "").trim();
  if (!Number.isFinite(quantity) || quantity <= 0) {
    toastMessage("Enter a quantity greater than zero");
    return;
  }
  if (priceMode === "Fixed" && (!priceText || !Number.isFinite(Number(priceText)) || Number(priceText) < 0)) {
    toastMessage("Enter a valid fixed price or choose another price mode");
    return;
  }

  const { error } = await state.supabase
    .from("listings")
    .update({
      material: form.get("material"),
      quantity,
      unit: form.get("unit"),
      area: String(form.get("area") || "").trim(),
      availability: String(form.get("availability") || "").trim(),
      price_mode: priceMode,
      price: priceMode === "Fixed" ? Number(priceText) : null,
      description: String(form.get("description") || "").trim()
    })
    .eq("id", listing.id);
  if (error) {
    showError(error, "Listing could not be updated");
    return;
  }
  toastMessage("Listing updated");
  location.hash = `/listing/${listing.id}`;
}

async function renderDetail(listingId) {
  let listing;
  try {
    listing = await loadListing(listingId);
  } catch (error) {
    return renderErrorPage("Listing could not be loaded", error.message);
  }
  if (!listing) {
    return renderErrorPage("Listing unavailable", "This listing may have been removed or is no longer available.");
  }
  const isOwner = state.user?.id === listing.owner_id;
  const isModerator = Boolean(state.profile?.is_moderator);

  app.innerHTML = `
    <a class="secondary" href="#/browse">Back to listings</a>
    <article class="card" style="margin-top:16px">
      <span class="status">${escapeHtml(listing.status)}</span>
      <h1>${escapeHtml(listing.material)}</h1>
      <p><strong>${escapeHtml(listing.quantity)} ${escapeHtml(listing.unit)}</strong></p>
      <p><strong>Area:</strong> ${escapeHtml(listing.area)}</p>
      <p><strong>Availability:</strong> ${escapeHtml(listing.availability)}</p>
      <p><strong>Price:</strong> ${formatPrice(listing)}</p>
      <p>${escapeHtml(listing.description)}</p>
      <p class="notice">Price, collection, and payment are arranged directly between the supplier and buyer.</p>
      ${listing.status === "available" && !isOwner ? `<div id="contactArea"><button id="revealContact" class="primary" type="button">Reveal contact</button></div>` : ""}
      ${!isOwner && state.user ? `<div class="actions">
        <button class="secondary" id="reportListing" type="button">Report listing</button>
        <button class="secondary" id="reportSupplier" type="button">Report supplier profile</button>
      </div>` : ""}
      ${isOwner ? `
        <h2>Listing outcome</h2>
        <label>Inquiry status
          <select id="outcomeSelect">
            <option value="none" ${listing.inquiry_state === "none" ? "selected" : ""}>No inquiry</option>
            <option value="inquiry" ${listing.inquiry_state === "inquiry" ? "selected" : ""}>Inquiry received</option>
            <option value="completed" ${listing.inquiry_state === "completed" ? "selected" : ""}>Exchange completed</option>
            <option value="other" ${listing.inquiry_state === "other" ? "selected" : ""}>Other</option>
          </select>
        </label>
        <div class="actions">
          ${listing.status !== "removed" && listing.status !== "hidden" && listing.status !== "completed" ? `<a class="secondary" href="#/edit/${encodeURIComponent(listing.id)}">Edit listing</a>` : ""}
          <button class="primary" id="saveOutcome" type="button">Save outcome</button>
          ${listing.status === "available" ? `<button class="secondary" id="unavailable" type="button">Mark unavailable</button>` : ""}
          ${listing.status === "unavailable" ? `<button class="secondary" id="reopen" type="button">Make available</button>` : ""}
          ${listing.status === "available" || listing.status === "unavailable" ? `<button class="danger-button" id="removeListing" type="button">Remove listing</button>` : ""}
        </div>
      ` : ""}
      ${isModerator && !isOwner ? `<div class="actions"><a class="secondary" href="#/moderation">Open moderation queue</a></div>` : ""}
    </article>
  `;

  document.querySelector("#revealContact")?.addEventListener("click", () => {
    runSafely(() => revealContact(listing), "Contact could not be revealed");
  });
  document.querySelector("#reportListing")?.addEventListener("click", () => openReport("listing", listing.id));
  document.querySelector("#reportSupplier")?.addEventListener("click", () => openReport("profile", listing.owner_id));
  document.querySelector("#saveOutcome")?.addEventListener("click", () => {
    runSafely(() => saveOutcome(listing), "Outcome could not be saved");
  });
  document.querySelector("#unavailable")?.addEventListener("click", () => {
    runSafely(() => changeStatus(listing, "unavailable"), "Listing status could not be changed");
  });
  document.querySelector("#reopen")?.addEventListener("click", () => {
    runSafely(() => changeStatus(listing, "available"), "Listing status could not be changed");
  });
  document.querySelector("#removeListing")?.addEventListener("click", () => {
    runSafely(() => changeStatus(listing, "removed"), "Listing status could not be changed");
  });
}

async function revealContact(listing) {
  if (!requireSignIn("Sign in to reveal contact details")) return;
  const button = document.querySelector("#revealContact");
  button.disabled = true;
  const { data, error } = await state.supabase.rpc("reveal_listing_contact", {
    p_listing_id: listing.id
  });
  if (error) {
    button.disabled = false;
    showError(error, "Contact could not be revealed");
    return;
  }
  const contact = Array.isArray(data) ? data[0] : data;
  if (!contact) {
    button.disabled = false;
    toastMessage("Supplier contact details are not available");
    return;
  }
  document.querySelector("#contactArea").innerHTML = `
    <div class="notice">
      <strong>${escapeHtml(contact.contact_method.toUpperCase())}:</strong>
      ${escapeHtml(contact.contact_value)}<br>
      Contact details are shared for direct discussion only.
    </div>
  `;
}

async function saveOutcome(listing) {
  const inquiryState = document.querySelector("#outcomeSelect").value;
  const updates = { inquiry_state: inquiryState };
  if (inquiryState === "completed") updates.status = "completed";
  const { error } = await state.supabase.from("listings").update(updates).eq("id", listing.id);
  if (error) {
    showError(error, "Outcome could not be saved");
    return;
  }
  toastMessage("Outcome saved");
  await render();
}

async function changeStatus(listing, status) {
  const { error } = await state.supabase
    .from("listings")
    .update({ status })
    .eq("id", listing.id);
  if (error) {
    showError(error, "Listing status could not be changed");
    return;
  }
  toastMessage(`Listing ${status}`);
  await render();
}

async function recordClientEvent(eventName, values = {}) {
  if (!state.user) return;
  const allowedFields = ["listing_id", "material", "status", "result_count"];
  const event = { actor_id: state.user.id, event_name: eventName };
  for (const field of allowedFields) {
    if (values[field] !== undefined) event[field] = values[field];
  }
  try {
    const { error } = await state.supabase.from("analytics_events").insert(event);
    if (error) showError(error, "Analytics event could not be recorded");
  } catch (error) {
    showError(error, "Analytics event could not be recorded");
  }
}

function openReport(type, targetId) {
  if (!requireSignIn("Sign in to report content")) return;
  if (!targetId) {
    toastMessage("The item to report could not be identified");
    return;
  }
  document.querySelector("#reportType").value = type;
  document.querySelector("#reportTargetId").value = targetId;
  document.querySelector("#reportReason").value = "";
  document.querySelector("#reportDetails").value = "";
  reportDialog.showModal();
}

async function submitReport(event) {
  event.preventDefault();
  if (!requireSignIn("Sign in to submit a report")) return;
  const form = new FormData(event.currentTarget);
  const report = {
    reporter_id: state.user.id,
    target_type: form.get("type"),
    target_id: form.get("targetId"),
    reason: form.get("reason"),
    details: String(form.get("details") || "").trim()
  };
  const { error } = await state.supabase.from("reports").insert(report);
  if (error) {
    showError(error, "Report could not be submitted");
    return;
  }
  reportDialog.close();
  toastMessage("Report submitted for moderator review");
}

async function renderDashboard() {
  if (!state.user) return renderSignInRequired("Moderator sign-in required", "Sign in with your moderator account to view pilot metrics.");
  if (!state.profile?.is_moderator) return renderErrorPage("Moderator access required", "A project administrator must grant moderator access in Supabase.");
  app.innerHTML = `<h1>Pilot dashboard</h1><p class="muted">Loading pilot metrics…</p>`;
  const { data, error } = await state.supabase.rpc("pilot_dashboard_metrics");
  if (error) return renderErrorPage("Dashboard could not be loaded", error.message);
  const metrics = data || {};
  const eventCounts = metrics.event_counts || {};
  app.innerHTML = `
    <h1>Pilot dashboard</h1>
    <p class="muted">Metrics are aggregated in Supabase. Analytics excludes contact values, exact coordinates, and listing descriptions.</p>
    <section class="metrics-grid" aria-label="Pilot learning metrics">
      <article class="card metric"><span>Listing starts</span><strong>${Number(metrics.listing_starts || 0)}</strong></article>
      <article class="card metric"><span>Published listings</span><strong>${Number(metrics.published_listings || 0)}</strong></article>
      <article class="card metric"><span>Searches</span><strong>${Number(metrics.searches || 0)}</strong></article>
      <article class="card metric"><span>Searches with results</span><strong>${Number(metrics.searches_with_results || 0)}</strong></article>
      <article class="card metric"><span>Listing response rate</span><strong>${formatPercent(metrics.response_rate)}</strong></article>
      <article class="card metric"><span>Exchange completion rate</span><strong>${formatPercent(metrics.completion_rate)}</strong></article>
      <article class="card metric"><span>Avg. time to first contact</span><strong>${formatMinutes(metrics.average_minutes_to_first_contact)}</strong></article>
      <article class="card metric"><span>Open reports</span><strong>${Number(metrics.open_reports || 0)}</strong></article>
    </section>
    <div class="card">
      <h2>Event coverage</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Event</th><th>Count</th></tr></thead>
          <tbody>${[
            "listing_started", "listing_published", "listing_edited", "listing_marked_unavailable",
            "search_performed", "listing_viewed", "supplier_contacted",
            "listing_inquiry_recorded", "exchange_completed", "listing_reported"
          ].map(name => `<tr><td>${name}</td><td>${Number(eventCounts[name] || 0)}</td></tr>`).join("")}</tbody>
        </table>
      </div>
    </div>
  `;
}

function formatPercent(value) {
  return `${(Number(value || 0) * 100).toFixed(1)}%`;
}

function formatMinutes(value) {
  if (value === null || value === undefined) return "—";
  const minutes = Number(value);
  return minutes < 60 ? `${minutes} min` : `${(minutes / 60).toFixed(1)} hr`;
}

async function renderModeration() {
  if (!state.user) return renderSignInRequired("Moderator sign-in required", "Sign in with your moderator account to review reports.");
  if (!state.profile?.is_moderator) return renderErrorPage("Moderator access required", "A project administrator must grant moderator access in Supabase.");
  app.innerHTML = `<h1>Moderation queue</h1><p class="muted">Loading reports…</p>`;
  const [reportResult, auditResult] = await Promise.all([
    state.supabase
      .from("reports")
      .select("id, target_type, target_id, reason, details, status, created_at, decision_reason")
      .order("created_at", { ascending: false })
      .limit(100),
    state.supabase
      .from("moderation_audit")
      .select("subject_type, subject_id, action, details, created_at")
      .order("created_at", { ascending: false })
      .limit(50)
  ]);
  if (reportResult.error) return renderErrorPage("Reports could not be loaded", reportResult.error.message);
  if (auditResult.error) return renderErrorPage("Audit history could not be loaded", auditResult.error.message);
  const reports = reportResult.data || [];
  const audit = auditResult.data || [];

  app.innerHTML = `
    <h1>Moderation queue</h1>
    ${reports.length ? `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Item</th><th>Reason and details</th><th>Status</th><th>Decision</th></tr></thead>
          <tbody>${reports.map(report => `
            <tr>
              <td>${escapeHtml(report.target_type)} · ${escapeHtml(report.target_id).slice(0, 8)}</td>
              <td><strong>${escapeHtml(report.reason)}</strong><br>${escapeHtml(report.details || "No details")}</td>
              <td><span class="pill">${escapeHtml(report.status)}</span></td>
              <td>${report.status === "open" ? `
                <button class="secondary moderate-action" data-id="${escapeHtml(report.id)}" data-action="retained" type="button">Retain</button>
                <button class="danger-button moderate-action" data-id="${escapeHtml(report.id)}" data-action="hidden" type="button">Hide</button>
                <button class="danger-button moderate-action" data-id="${escapeHtml(report.id)}" data-action="removed" type="button">Remove</button>
              ` : escapeHtml(report.decision_reason || report.status)}</td>
            </tr>
          `).join("")}</tbody>
        </table>
      </div>
    ` : `<div class="empty"><h2>No reports</h2><p>The review queue is clear.</p></div>`}
    <section class="card" style="margin-top:20px">
      <h2>Audit history</h2>
      ${audit.length ? `<div class="table-wrap"><table><thead><tr><th>Subject</th><th>Action</th><th>Time</th></tr></thead><tbody>${audit.map(entry =>
        `<tr><td>${escapeHtml(entry.subject_type)} · ${escapeHtml(entry.subject_id).slice(0, 8)}</td><td>${escapeHtml(entry.action)}</td><td>${escapeHtml(new Date(entry.created_at).toLocaleString())}</td></tr>`
      ).join("")}</tbody></table></div>` : `<p class="muted">No audit activity yet.</p>`}
    </section>
  `;
  document.querySelectorAll(".moderate-action").forEach(button => {
    button.addEventListener("click", () => {
      runSafely(
        () => moderateReport(button.dataset.id, button.dataset.action),
        "Moderation decision could not be saved"
      );
    });
  });
}

async function moderateReport(reportId, decision) {
  const decisionReason = window.prompt(`Why are you choosing to ${decision} this report?`);
  if (decisionReason === null) return;
  if (decisionReason.trim().length < 3) {
    toastMessage("Enter a decision reason of at least 3 characters");
    return;
  }
  const { error } = await state.supabase.rpc("moderate_report", {
    p_report_id: reportId,
    p_decision: decision,
    p_reason: decisionReason.trim()
  });
  if (error) {
    showError(error, "Moderation decision could not be saved");
    return;
  }
  toastMessage(`Report ${decision}`);
  await renderModeration();
}

async function deleteAccount() {
  if (!state.session?.access_token) {
    toastMessage("Sign in again before deleting your account");
    return;
  }
  const confirmed = window.confirm("Permanently delete your account, profile, and listings? This cannot be undone.");
  if (!confirmed) return;
  const response = await fetch("/api/delete-account", {
    method: "POST",
    headers: { Authorization: `Bearer ${state.session.access_token}` }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    toastMessage(result.error || "Account deletion failed; contact support");
    return;
  }
  const { error } = await state.supabase.auth.signOut({ scope: "local" });
  if (error) {
    showError(error, "Account was deleted, but sign-out did not complete");
    return;
  }
  accountDialog.close();
  toastMessage("Account and associated listings deleted");
  await render();
}

function renderErrorPage(title, message) {
  app.innerHTML = `
    <div class="empty">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(message)}</p>
      <a class="secondary" href="#/browse">Back to browse</a>
    </div>
  `;
}

function updateConnectivity() {
  const banner = document.querySelector("#offlineBanner");
  if (banner) banner.classList.toggle("visible", !navigator.onLine);
}
