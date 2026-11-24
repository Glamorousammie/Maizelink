const MATERIALS = [
  "Stalks",
  "Leaves / stover",
  "Husks",
  "Cobs",
  "Damaged grain",
  "Other"
];

const UNITS = ["bags", "kg", "tonnes", "bundles", "truck loads"];

const state = {
  profile: read("maizelink-profile", null),
  listings: read("maizelink-listings", null),
  analytics: read("maizelink-events", [])
};

if (!state.listings) {
  state.listings = [
    {
      id: crypto.randomUUID(),
      material: "Cobs",
      quantity: 25,
      unit: "bags",
      area: "Ile-Ife",
      availability: "Available now",
      priceMode: "Negotiable",
      price: "",
      description: "Dry cobs collected after harvest. Suitable for pickup after 4 pm.",
      status: "available",
      owner: "demo-supplier",
      inquiry: "none",
      createdAt: new Date().toISOString()
    },
    {
      id: crypto.randomUUID(),
      material: "Leaves / stover",
      quantity: 2,
      unit: "truck loads",
      area: "Ilesa",
      availability: "This week",
      priceMode: "Fixed",
      price: "18000",
      description: "Stover gathered in one place. Buyer arranges collection.",
      status: "available",
      owner: "demo-supplier",
      inquiry: "none",
      createdAt: new Date().toISOString()
    }
  ];
  write("maizelink-listings", state.listings);
}

const app = document.querySelector("#app");
const toast = document.querySelector("#toast");
const accountDialog = document.querySelector("#accountDialog");

window.addEventListener("hashchange", render);
document.querySelector("#accountButton").addEventListener("click", openAccount);
document.querySelector("#closeAccount").addEventListener("click", () => accountDialog.close());
document.querySelector("#accountForm").addEventListener("submit", saveProfile);

render();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

function read(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function track(name, dimensions = {}) {
  state.analytics.push({
    name,
    dimensions,
    at: new Date().toISOString()
  });
  write("maizelink-events", state.analytics);
}

function toastMessage(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastMessage.timer);
  toastMessage.timer = window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

function openAccount() {
  const profile = state.profile || {};
  document.querySelector("#profileName").value = profile.name || "";
  document.querySelector("#contactMethod").value = profile.contactMethod || "phone";
  document.querySelector("#contactValue").value = profile.contactValue || "";
  accountDialog.showModal();
}

function saveProfile(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  state.profile = {
    name: form.get("name").trim(),
    contactMethod: form.get("contactMethod"),
    contactValue: form.get("contactValue").trim()
  };
  write("maizelink-profile", state.profile);
  accountDialog.close();
  toastMessage("Profile saved");
  render();
}

function render() {
  const route = location.hash.replace(/^#/, "") || "/";
  if (route === "/") return renderHome();
  if (route === "/browse") return renderBrowse();
  if (route === "/create") return renderCreate();
  if (route.startsWith("/edit/")) return renderEdit(decodeURIComponent(route.split("/")[2]));
  if (route.startsWith("/listing/")) return renderDetail(decodeURIComponent(route.split("/")[2]));
  renderHome();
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

function renderBrowse() {
  track("search_performed", { route: "browse" });
  app.innerHTML = `
    <h1>Browse listings</h1>
    <div class="filters" role="search">
      <label>Material
        <select id="materialFilter">
          <option value="">All materials</option>
          ${MATERIALS.map(value => `<option>${value}</option>`).join("")}
        </select>
      </label>
      <label>Area
        <input id="areaFilter" placeholder="For example, Ile-Ife">
      </label>
      <button id="applyFilters" class="primary" type="button">Apply filters</button>
    </div>
    <div id="listingGrid" class="listing-grid"></div>
  `;
  document.querySelector("#applyFilters").addEventListener("click", applyFilters);
  applyFilters();
}

function applyFilters() {
  const material = document.querySelector("#materialFilter")?.value || "";
  const area = document.querySelector("#areaFilter")?.value.trim().toLowerCase() || "";
  const matches = state.listings.filter(listing =>
    listing.status === "available" &&
    (!material || listing.material === material) &&
    (!area || listing.area.toLowerCase().includes(area))
  );

  track("search_performed", {
    material: material || "all",
    area: area || "all",
    resultCount: matches.length
  });

  const grid = document.querySelector("#listingGrid");
  if (!matches.length) {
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
      applyFilters();
    });
    return;
  }

  grid.innerHTML = matches.map(listing => `
    <article class="card listing-card">
      <span class="status">${escapeHtml(listing.status)}</span>
      <h2>${escapeHtml(listing.material)}</h2>
      <p><strong>${escapeHtml(listing.quantity)} ${escapeHtml(listing.unit)}</strong></p>
      <p class="meta">${escapeHtml(listing.area)} · ${escapeHtml(listing.availability)}</p>
      <p class="meta">${listing.priceMode === "Fixed" ? `₦${escapeHtml(listing.price)} · fixed` : "Price negotiable"}</p>
      <div class="spacer"></div>
      <a class="secondary" href="#/listing/${encodeURIComponent(listing.id)}">View listing</a>
    </article>
  `).join("");
}

function renderCreate() {
  app.innerHTML = `
    <h1>Post available material</h1>
    <p class="muted">Only publish information you are comfortable sharing publicly.</p>
    ${!state.profile ? `<p class="notice">Set up your profile and public contact method before publishing.</p>` : ""}
    <div class="card">
      <form id="listingForm">
        <div class="form-grid">
          <label>By-product type *
            <select name="material" required>
              ${MATERIALS.map(value => `<option>${value}</option>`).join("")}
            </select>
          </label>
          <label>Approximate quantity *
            <input name="quantity" type="number" min="0.01" step="0.01" required>
          </label>
          <label>Unit *
            <select name="unit" required>
              ${UNITS.map(value => `<option>${value}</option>`).join("")}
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

  track("listing_started");
  document.querySelector("#listingForm").addEventListener("submit", publishListing);
}

function publishListing(event) {
  event.preventDefault();
  if (!state.profile) {
    toastMessage("Set up your profile before publishing");
    openAccount();
    return;
  }

  const form = new FormData(event.currentTarget);
  const quantity = Number(form.get("quantity"));
  const priceMode = form.get("priceMode");
  if (!Number.isFinite(quantity) || quantity <= 0) {
    toastMessage("Enter a quantity greater than zero");
    return;
  }
  if (priceMode === "Fixed" && !form.get("price")) {
    toastMessage("Enter a fixed price or choose another price mode");
    return;
  }
  if (priceMode === "Fixed" && Number(form.get("price")) < 0) {
    toastMessage("The fixed price cannot be negative");
    return;
  }

  const listing = {
    id: crypto.randomUUID(),
    material: form.get("material"),
    quantity,
    unit: form.get("unit"),
    area: form.get("area").trim(),
    availability: form.get("availability").trim(),
    priceMode,
    price: priceMode === "Fixed" ? form.get("price").trim() : "",
    description: form.get("description").trim(),
    status: "available",
    owner: "demo-supplier",
    inquiry: "none",
    createdAt: new Date().toISOString()
  };

  state.listings.unshift(listing);
  write("maizelink-listings", state.listings);
  track("listing_published", { material: listing.material, status: listing.status });
  toastMessage("Listing published");
  location.hash = `/listing/${listing.id}`;
}

function renderEdit(listingId) {
  const listing = state.listings.find(item => item.id === listingId);
  if (!listing) {
    app.innerHTML = `<div class="empty"><h1>Listing unavailable</h1><a class="secondary" href="#/browse">Back to browse</a></div>`;
    return;
  }

  app.innerHTML = `
    <h1>Edit listing</h1>
    <div class="card">
      <form id="editForm">
        <div class="form-grid">
          <label>By-product type *
            <select name="material" required>
              ${MATERIALS.map(value => `<option ${listing.material === value ? "selected" : ""}>${value}</option>`).join("")}
            </select>
          </label>
          <label>Approximate quantity *
            <input name="quantity" type="number" min="0.01" step="0.01" required value="${escapeHtml(listing.quantity)}">
          </label>
          <label>Unit *
            <select name="unit" required>
              ${UNITS.map(value => `<option ${listing.unit === value ? "selected" : ""}>${value}</option>`).join("")}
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
                `<option ${listing.priceMode === value ? "selected" : ""}>${value}</option>`
              ).join("")}
            </select>
          </label>
          <label>Fixed price
            <input name="price" type="number" min="0" step="1" value="${escapeHtml(listing.price)}">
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

  document.querySelector("#editForm").addEventListener("submit", event => saveEdit(event, listing));
}

function saveEdit(event, listing) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const quantity = Number(form.get("quantity"));
  if (!Number.isFinite(quantity) || quantity <= 0) {
    toastMessage("Enter a quantity greater than zero");
    return;
  }
  const priceMode = form.get("priceMode");
  if (priceMode === "Fixed" && !form.get("price")) {
    toastMessage("Enter a fixed price or choose another price mode");
    return;
  }
  if (priceMode === "Fixed" && Number(form.get("price")) < 0) {
    toastMessage("The fixed price cannot be negative");
    return;
  }

  listing.material = form.get("material");
  listing.quantity = quantity;
  listing.unit = form.get("unit");
  listing.area = form.get("area").trim();
  listing.availability = form.get("availability").trim();
  listing.priceMode = form.get("priceMode");
  listing.price = listing.priceMode === "Fixed" ? form.get("price").trim() : "";
  listing.description = form.get("description").trim();

  write("maizelink-listings", state.listings);
  track("listing_edited", { listingId: listing.id, material: listing.material });
  toastMessage("Listing updated");
  location.hash = `/listing/${listing.id}`;
}

function renderDetail(listingId) {
  const listing = state.listings.find(item => item.id === listingId);
  if (!listing) {
    app.innerHTML = `
      <div class="empty">
        <h1>Listing unavailable</h1>
        <p>This listing may have been removed or is no longer available.</p>
        <a class="secondary" href="#/browse">Back to browse</a>
      </div>
    `;
    return;
  }

  track("listing_viewed", { material: listing.material, status: listing.status });

  app.innerHTML = `
    <a class="secondary" href="#/browse">← Back to listings</a>
    <article class="card" style="margin-top:16px">
      <span class="status">${escapeHtml(listing.status)}</span>
      <h1>${escapeHtml(listing.material)}</h1>
      <p><strong>${escapeHtml(listing.quantity)} ${escapeHtml(listing.unit)}</strong></p>
      <p><strong>Area:</strong> ${escapeHtml(listing.area)}</p>
      <p><strong>Availability:</strong> ${escapeHtml(listing.availability)}</p>
      <p><strong>Price:</strong> ${listing.priceMode === "Fixed"
        ? `₦${escapeHtml(listing.price)}`
        : escapeHtml(listing.priceMode)}</p>
      <p>${escapeHtml(listing.description)}</p>
      <p class="notice">Price, collection, and payment are arranged directly between the supplier and buyer.</p>
      <div id="contactArea"></div>
      <h2>Listing outcome</h2>
      <label>Inquiry status
        <select id="outcomeSelect">
          <option value="none" ${listing.inquiry === "none" ? "selected" : ""}>No inquiry</option>
          <option value="inquiry" ${listing.inquiry === "inquiry" ? "selected" : ""}>Inquiry received</option>
          <option value="completed" ${listing.inquiry === "completed" ? "selected" : ""}>Exchange completed</option>
          <option value="other" ${listing.inquiry === "other" ? "selected" : ""}>Other</option>
        </select>
      </label>
      <div class="actions">
        <a class="secondary" href="#/edit/${encodeURIComponent(listing.id)}">Edit listing</a>
        <button class="primary" id="saveOutcome" type="button">Save outcome</button>
        ${listing.status === "available" ? `<button class="secondary" id="unavailable" type="button">Mark unavailable</button>` : ""}
        ${listing.status === "unavailable" ? `<button class="secondary" id="reopen" type="button">Make available</button>` : ""}
        ${listing.status !== "removed" ? `<button class="danger-button" id="removeListing" type="button">Remove listing</button>` : ""}
      </div>
    </article>
  `;

  setupContact(listing);
  document.querySelector("#saveOutcome").addEventListener("click", () => saveOutcome(listing));
  document.querySelector("#unavailable")?.addEventListener("click", () => changeStatus(listing, "unavailable"));
  document.querySelector("#reopen")?.addEventListener("click", () => changeStatus(listing, "available"));
  document.querySelector("#removeListing")?.addEventListener("click", () => changeStatus(listing, "removed"));
}

function setupContact(listing) {
  const contactArea = document.querySelector("#contactArea");
  contactArea.innerHTML = `<button id="revealContact" class="primary" type="button">Reveal contact</button>`;

  document.querySelector("#revealContact").addEventListener("click", () => {
    if (!state.profile) {
      toastMessage("Set up your profile to reveal contact");
      openAccount();
      return;
    }

    contactArea.innerHTML = `
      <div class="notice">
        <strong>${escapeHtml(state.profile.contactMethod.toUpperCase())}:</strong>
        ${escapeHtml(state.profile.contactValue)}<br>
        Contact details are shared for direct discussion only.
      </div>
    `;
    track("supplier_contacted", {
      method: state.profile.contactMethod,
      listingId: listing.id
    });
  });
}

function saveOutcome(listing) {
  listing.inquiry = document.querySelector("#outcomeSelect").value;
  if (listing.inquiry === "completed") listing.status = "completed";
  write("maizelink-listings", state.listings);
  track("listing_inquiry_recorded", { outcome: listing.inquiry });
  if (listing.inquiry === "completed") {
    track("exchange_completed", { listingId: listing.id });
  }
  toastMessage("Outcome saved");
  render();
}

function changeStatus(listing, status) {
  listing.status = status;
  write("maizelink-listings", state.listings);
  if (status === "unavailable") {
    track("listing_marked_unavailable", { listingId: listing.id });
  }
  toastMessage(`Listing ${status}`);
  render();
}
