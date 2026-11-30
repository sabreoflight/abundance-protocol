// The course moved to its own domain on 2026-11-30.
// Every humanplanetmedia.com/abundance URL now 301s to the same path on
// missionabundance.ca, keeping the query string, so shared links, the
// Instagram bio and search results all land on the right page.
// (The old reverse-proxy version is in git history: commit f500983.)

const TARGET = "https://missionabundance.ca";
const MOUNT = "/abundance";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    let path = url.pathname.slice(MOUNT.length);
    if (path === "" || !path.startsWith("/")) path = "/" + path;
    return Response.redirect(TARGET + path + url.search, 301);
  },
};
