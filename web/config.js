// API base URL — set window.MEMORY_API_BASE before this script loads to point
// at a remote backend (e.g. GitHub Pages → Azure deployment).
//
// Example in index.html before <script src="config.js">:
//   <script>window.MEMORY_API_BASE = "https://my-api.azurewebsites.net";</script>
//
// Default "" = same-origin (FastAPI serves both API and static files).
window.MEMORY_API_BASE = window.MEMORY_API_BASE || "";
