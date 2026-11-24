# MaizeLink Phase 1 Prototype

Phase 1 is a dependency-free, mobile-first PWA prototype for validating the main MaizeLink journeys.

## Run locally

Open the folder in VS Code and start a static server, for example:

```powershell
python -m http.server 4173
```

Then open `http://localhost:4173`.

The current environment does not have Node.js or Python available on its command path, so the implementation was also validated through a temporary PowerShell HTTP listener on the same address.

## Supported Phase 1 journeys

- Set and preview a basic profile and contact method.
- Create, publish, edit, remove, reopen, and complete listings.
- Browse active listings.
- Filter by material and public area.
- View listing details and reveal the profile contact method.
- Record an inquiry or exchange outcome.
- Record the Phase 1 analytics events in local storage.

Data is stored in browser `localStorage`. This prototype does not include real authentication, a backend, PostgreSQL/PostGIS, or server-side privacy enforcement.

## Analytics event names

- `listing_started`
- `listing_published`
- `listing_edited`
- `listing_marked_unavailable`
- `search_performed`
- `listing_viewed`
- `supplier_contacted`
- `listing_inquiry_recorded`
- `exchange_completed`

Events can be inspected in browser storage under `maizelink-events`.
