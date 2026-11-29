const AQI_LABELS = [
  { max: 50, key: "good", label: "Good", short: "GOOD", color: "#34d399", soft: "rgba(52,211,153,.14)", summary: "Air quality is satisfactory and pollution poses little or no risk.", action: "Normal outdoor activity is safe for everyone." },
  { max: 100, key: "moderate", label: "Moderate", short: "MODERATE", color: "#facc15", soft: "rgba(250,204,21,.14)", summary: "Air quality is acceptable, but a few pollutants may affect sensitive people.", action: "Sensitive people should consider reducing prolonged outdoor exertion." },
  { max: 150, key: "sensitive", label: "Unhealthy for Sensitive Groups", short: "SENSITIVE", color: "#fb923c", soft: "rgba(251,146,60,.14)", summary: "Sensitive groups may feel effects while the general public is less likely to be affected.", action: "Children, older adults and people with heart or lung conditions should reduce prolonged exertion." },
  { max: 200, key: "unhealthy", label: "Unhealthy", short: "UNHEALTHY", color: "#f87171", soft: "rgba(248,113,113,.14)", summary: "Everyone may begin to experience health effects; sensitive groups may experience serious effects.", action: "Reduce prolonged outdoor activity and keep windows closed." },
  { max: 300, key: "very-unhealthy", label: "Very Unhealthy", short: "VERY UNHEALTHY", color: "#c084fc", soft: "rgba(192,132,252,.14)", summary: "Health alert: the risk of health effects is increased for everyone.", action: "Avoid outdoor exertion and use a clean-air room or high-efficiency filter." },
  { max: Infinity, key: "hazardous", label: "Hazardous", short: "HAZARDOUS", color: "#fb7185", soft: "rgba(251,113,133,.14)", summary: "Health warning of emergency conditions for the entire population.", action: "Remain indoors and follow local public-health guidance." }
];

const DEFAULT_PLACE = { name: "New Delhi", region: "Delhi", country: "India", latitude: 28.6139, longitude: 77.209 };
const PLACE_KEY = "vayra:place";

function statusFor(aqi) {
  return AQI_LABELS.find((item) => aqi <= item.max) || AQI_LABELS[AQI_LABELS.length - 1];
}

function savedPlace() {
  try {
    const value = JSON.parse(localStorage.getItem(PLACE_KEY));
    if (typeof value?.latitude === "number" && typeof value?.longitude === "number") return value;
  } catch {}
  return DEFAULT_PLACE;
}

function icon(name) {
  const icons = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
    location: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6v5h-5"/><path d="M18.5 15a7 7 0 1 1-1.7-7.5L20 11"/></svg>',
  };
  return icons[name] || "";
}

function formatTime(value) {
  if (!value) return "Now";
  const date = new Date(value);
  return date.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
}

async function fetchAir(place) {
  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: "us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,dust,uv_index",
    hourly: "us_aqi,pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,ozone",
    past_days: "1",
    forecast_days: "3",
    timezone: "auto"
  });
  const response = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`);
  if (!response.ok) throw new Error(`Air quality service returned ${response.status}`);
  const json = await response.json();
  const current = json.current || {};
  const hourly = json.hourly || {};
  const times = hourly.time || [];
  const forecast = times.map((time, index) => ({
    time,
    aqi: hourly.us_aqi?.[index] ?? null,
    pm25: hourly.pm2_5?.[index] ?? null,
    pm10: hourly.pm10?.[index] ?? null,
    no2: hourly.nitrogen_dioxide?.[index] ?? null,
    so2: hourly.sulphur_dioxide?.[index] ?? null,
    o3: hourly.ozone?.[index] ?? null
  })).filter((item) => item.aqi !== null);
  return {
    current: {
      aqi: current.us_aqi ?? Math.round(current.pm2_5 ?? 0),
      europeanAqi: current.european_aqi ?? null,
      pm25: current.pm2_5 ?? null,
      pm10: current.pm10 ?? null,
      no2: current.nitrogen_dioxide ?? null,
      so2: current.sulphur_dioxide ?? null,
      o3: current.ozone ?? null,
      co: current.carbon_monoxide ?? null,
      dust: current.dust ?? null,
      uv: current.uv_index ?? null,
      time: current.time
    },
    forecast
  };
}

let place = savedPlace();
let data = null;
let loading = true;
let refreshing = false;
let error = "";
let searchTimer = null;

function dialArc(aqi) {
  const clamped = Math.min(Math.max(aqi, 0), 500);
  const fraction = clamped / 500;
  const start = 220;
  const sweep = 260 * fraction;
  const radius = 112;
  const cx = 150;
  const cy = 150;
  const radians = (degrees) => (degrees - 90) * Math.PI / 180;
  const point = (degrees) => [cx + radius * Math.cos(radians(degrees)), cy + radius * Math.sin(radians(degrees))];
  const [x1, y1] = point(start);
  const [x2, y2] = point(start + sweep);
  const large = sweep > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2}`;
}

function renderSkeleton() {
  return `<section class="card rise"><div class="card-head"><div><span class="eyebrow">Current air quality</span><h1>${place.name}</h1></div></div><div class="dial-skeleton"><div class="pulse-circle"></div><div class="pulse-line short"></div><div class="pulse-block"></div></div></section>`;
}

function renderDial() {
  if (!data) return renderSkeleton();
  const aqi = data.current.aqi ?? 0;
  const status = statusFor(aqi);
  return `<section class="card rise">
    <div class="dial-head">
      <div><span class="eyebrow">Current air quality</span><h1>${place.name}</h1><p class="place-meta">${place.region || place.country || ""}</p></div>
      <span class="status-chip" style="color:${status.color};border-color:${status.color}55;background:${status.soft}"><i class="dot" style="background:${status.color}"></i>${status.short}</span>
    </div>
    <div class="dial">
      <svg class="dial-svg" viewBox="0 0 300 300" aria-label="AQI ${aqi}">
        <path class="dial-track" d="M 58 250 A 112 112 0 1 1 242 250"/>
        <path class="dial-scale" d="M 58 250 A 112 112 0 1 1 242 250" stroke="${status.color}" style="stroke-dasharray:${aqi / 500 * 352} 352"/>
        <path d="${dialArc(aqi)}" fill="none" stroke="${status.color}" stroke-width="10" stroke-linecap="round"/>
        <text class="dial-tick" x="34" y="255">0</text><text class="dial-tick" x="265" y="255">500</text>
      </svg>
      <div class="dial-center"><strong class="dial-value">${Math.round(aqi)}</strong><span class="dial-unit">US AQI</span><span class="dial-chip" style="background:${status.soft};color:${status.color}">${status.label}</span></div>
    </div>
    <div class="dial-foot">
      <div><span>PM2.5</span><strong>${data.current.pm25 != null ? data.current.pm25.toFixed(1) : "—"} <em>µg/m³</em></strong></div>
      <div><span>PM10</span><strong>${data.current.pm10 != null ? data.current.pm10.toFixed(1) : "—"} <em>µg/m³</em></strong></div>
      <div><span>EU AQI</span><strong>${data.current.europeanAqi != null ? Math.round(data.current.europeanAqi) : "—"}</strong></div>
    </div>
  </section>`;
}

function renderAnalysis() {
  if (!data) return "";
  const aqi = data.current.aqi;
  const status = statusFor(aqi);
  const drivers = [
    ["PM2.5", data.current.pm25, 15, "#38e2b0"],
    ["PM10", data.current.pm10, 45, "#60a5fa"],
    ["NO₂", data.current.no2, 25, "#fb923c"],
    ["O₃", data.current.o3, 100, "#c084fc"]
  ];
  return `<section class="card rise">
    <div class="card-head"><div><span class="eyebrow">VAYRA analysis</span><h2>Why this reading matters</h2></div><span class="badge-soft">Live</span></div>
    <p class="analysis-headline">${aqi <= 50 ? "The air is in a healthy range." : aqi <= 100 ? "Pollution is elevated but manageable." : "Pollution is affecting the local air quality."}</p>
    <div class="analysis-body"><p>${status.summary}</p><p>${status.action}</p></div>
    <div class="drivers">${drivers.map(([label, value, limit, color]) => {
      const numeric = value ?? 0;
      const percent = Math.min(numeric / limit * 100, 100);
      return `<div class="driver"><div class="driver-top"><span>${label}</span><strong>${value != null ? value.toFixed(1) : "—"}</strong></div><div class="driver-bar"><span style="width:${percent}%;background:${color}"></span></div><div class="driver-level">${numeric > limit ? "Above" : "Below"} WHO limit</div></div>`;
    }).join("")}</div>
    <div class="sources"><span class="eyebrow">Data confidence</span><div class="source-chips"><span class="source-chip conf-high">CAMS · High confidence</span><span class="source-chip">Updated ${formatTime(data.current.time)}</span></div><p class="source-note">Open-Meteo air-quality model • hourly local forecast</p></div>
  </section>`;
}

function renderAlerts() {
  if (!data) return "";
  const aqi = data.current.aqi;
  const pm25 = data.current.pm25;
  const alerts = [];
  if (aqi > 150) alerts.push({ level: "danger", title: "Health alert", message: "Sensitive groups should avoid prolonged outdoor exertion.", eta: "now" });
  else if (aqi > 100) alerts.push({ level: "warning", title: "Outdoor caution", message: "Consider shorter outdoor sessions and keep medication nearby.", eta: "now" });
  else alerts.push({ level: "info", title: "Good outdoor window", message: "Most people can continue normal outdoor activity.", eta: "now" });
  if (pm25 > 15) alerts.push({ level: pm25 > 55 ? "danger" : "warning", title: `PM2.5 is ${(pm25 / 15).toFixed(1)}× the WHO limit`, message: "Fine particles reach deep into the lungs and bloodstream.", eta: "now" });
  return `<section class="alerts">${alerts.map((alert) => `<article class="alert alert-${alert.level}"><span class="alert-icon">${alert.level === "info" ? "i" : alert.level === "danger" ? "!" : "▲"}</span><div><h3>${alert.title}</h3><p>${alert.message}</p></div><span class="alert-eta">peak ${alert.eta}</span></article>`).join("")}</section>`;
}

function renderForecast() {
  if (!data) return "";
  const points = data.forecast.slice(0, 72);
  if (!points.length) return `<section class="card chart-card"><div class="chart-empty">No forecast is available yet.</div></section>`;
  const width = 720, height = 260, left = 42, right = 18, top = 18, bottom = 34;
  const max = Math.max(150, ...points.map((p) => p.aqi || 0));
  const x = (i) => left + i / (points.length - 1) * (width - left - right);
  const y = (value) => top + (1 - value / max) * (height - top - bottom);
  const line = points.map((p, i) => `${i ? "L" : "M"} ${x(i)} ${y(p.aqi)}`).join(" ");
  const area = `${line} L ${x(points.length - 1)} ${height - bottom} L ${x(0)} ${height - bottom} Z`;
  const peakIndex = points.reduce((best, p, i) => (p.aqi > points[best].aqi ? i : best), 0);
  const labels = [0, 8, 16, 24].map((i) => points[i]).filter(Boolean);
  return `<section class="card chart-card rise">
    <div class="card-head"><div><span class="eyebrow">Hourly forecast</span><h2>Where the air is heading</h2></div><div class="legend"><span class="legend-item"><i style="background:#38e2b0"></i>US AQI</span><span class="legend-item"><i class="dash"></i>WHO guide</span></div></div>
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Hourly AQI forecast">
        <defs><linearGradient id="aqiFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38e2b0" stop-opacity=".28"/><stop offset="1" stop-color="#38e2b0" stop-opacity="0"/></linearGradient></defs>
        ${[0,.25,.5,.75,1].map((f) => `<line x1="${left}" x2="${width-right}" y1="${top+f*(height-top-bottom)}" y2="${top+f*(height-top-bottom)}" stroke="rgba(148,190,220,.09)"/>`).join("")}
        <line x1="${left}" x2="${width-right}" y1="${y(100)}" y2="${y(100)}" stroke="rgba(250,204,21,.4)" stroke-dasharray="5 5"/>
        <path d="${area}" fill="url(#aqiFill)"/><path d="${line}" fill="none" stroke="#38e2b0" stroke-width="3"/>
        <circle cx="${x(peakIndex)}" cy="${y(points[peakIndex].aqi)}" r="5" fill="#38e2b0" stroke="#071019" stroke-width="3"/>
        <text class="chart-now" x="${x(peakIndex)}" y="${Math.max(12,y(points[peakIndex].aqi)-12)}" text-anchor="middle">PEAK</text>
        ${labels.map((p,i) => { const pi = points.indexOf(p); return `<text class="chart-axis" x="${x(pi)}" y="${height-8}" text-anchor="${i===0?"start":i===labels.length-1?"end":"middle"}">${formatTime(p.time).replace(", ", " ").replace(" AM","").replace(" PM","")}</text>`; }).join("")}
      </svg>
    </div><p class="chart-note">US AQI model • Peak reading at ${formatTime(points[peakIndex].time)}</p>
  </section>`;
}

function renderPollutants() {
  if (!data) return "";
  const list = [
    ["PM2.5", "Fine particulate matter", "pm25", 15, "#38e2b0"],
    ["PM10", "Coarse particulate matter", "pm10", 45, "#60a5fa"],
    ["NO₂", "Nitrogen dioxide", "no2", 25, "#fb923c"],
    ["O₃", "Ground-level ozone", "o3", 100, "#c084fc"],
    ["SO₂", "Sulphur dioxide", "so2", 40, "#f472b6"]
  ];
  return `<section class="card pollutant-card rise"><div class="card-head"><div><span class="eyebrow">Pollution indicators</span><h2>What is in the air</h2></div></div><div class="pollutant-list">${list.map(([label, full, key, limit, color]) => {
    const value = data.current[key];
    const percent = value == null ? 0 : Math.min(value / limit * 100, 100);
    return `<div class="pollutant"><div class="pollutant-top"><div><span class="pollutant-name">${label}</span><span class="pollutant-full">${full}</span></div><div class="pollutant-value"><strong>${value == null ? "—" : value.toFixed(1)}</strong><span>µg/m³</span></div></div><div class="pollutant-bar"><span style="width:${percent}%;background:${color}"></span></div><div class="pollutant-meta">${value == null ? "No reading" : value > limit ? "Above 24-hour WHO guide" : "Within 24-hour WHO guide"}</div></div>`;
  }).join("")}</div></section>`;
}

const personas = [
  { key: "general", label: "Everyone", blurb: "General guidance" },
  { key: "children", label: "Children", blurb: "Outdoor play" },
  { key: "elderly", label: "Older adults", blurb: "Extra caution" },
  { key: "asthma", label: "Asthma", blurb: "Airway support" }
];
let persona = "general";

function adviceFor(aqi, key) {
  if (aqi <= 50) return {
    headline: "This is a good window for outdoor activity.",
    bullets: ["Exercise and long walks are fine.", "Open windows briefly to refresh indoor air.", "Keep your usual allergy and asthma routines.", "Check the forecast before planning travel."],
    home: "Use a normal air filter if indoor air feels stale.",
    outdoor: "Stay active; no AQI-based restriction is needed."
  };
  if (aqi <= 100) return {
    headline: "Most people are fine, but sensitive groups can take simple precautions.",
    bullets: ["Keep outdoor sessions moderate.", "Close windows near busy roads.", "Use medication as prescribed.", "Watch for coughing or unusual fatigue."],
    home: "A HEPA filter helps if windows stay closed.",
    outdoor: "Sensitive people may prefer the lower-pollution hours."
  };
  return {
    headline: "Reduce exposure and plan the day around cleaner air windows.",
    bullets: ["Move exercise indoors or postpone it.", "Close windows and use recirculation.", "Wear a fitted respirator for essential travel.", "Keep medication and emergency contacts nearby."],
    home: "Use a HEPA filter or clean-air room.",
    outdoor: "Avoid traffic-heavy streets and prolonged exertion."
  };
}

function renderHealth() {
  if (!data) return "";
  const advice = adviceFor(data.current.aqi, persona);
  return `<section class="card health-card rise"><div class="card-head"><div><span class="eyebrow">Health recommendations</span><h2>Advice for the people you care about</h2></div></div>
    <div class="persona-tabs" role="tablist">${personas.map((p) => `<button type="button" role="tab" aria-selected="${persona===p.key}" class="persona ${persona===p.key?"is-active":""}" data-persona="${p.key}"><strong>${p.label}</strong><span>${p.blurb}</span></button>`).join("")}</div>
    <p class="health-headline">${advice.headline}</p>
    <ul class="advice-list">${advice.bullets.map((bullet) => `<li><span class="tick">✓</span>${bullet}</li>`).join("")}</ul>
    <div class="advice-tiles"><div class="advice-tile"><span class="tile-label">At home</span><p>${advice.home}</p></div><div class="advice-tile"><span class="tile-label">Outdoor</span><p>${advice.outdoor}</p></div></div>
  </section>`;
}

const chatMessages = [{ role: "assistant", text: "I can explain this reading, help plan your commute or suggest safer outdoor timing." }];

function chatReply(question) {
  const q = question.toLowerCase();
  if (q.includes("safe") || q.includes("outdoor")) return data?.current.aqi <= 100 ? "Yes—today's reading is suitable for moderate outdoor activity. Sensitive groups may prefer shorter sessions." : "Keep essential outdoor time brief today. Move exercise indoors and avoid traffic-heavy routes.";
  if (q.includes("pm2") || q.includes("particle")) return "PM2.5 is fine particulate matter that can reach deep into the lungs and bloodstream. A HEPA filter is the most effective indoor step.";
  if (q.includes("commute") || q.includes("travel")) return "Prefer quieter routes, keep windows closed while in traffic, and avoid waiting beside idling vehicles.";
  if (q.includes("mask")) return "Use a well-fitted N95 or equivalent respirator for essential outdoor travel when pollution is elevated.";
  return "The current reading is summarized in the dashboard above. Lower AQI and lower PM2.5 mean less risk; sensitive groups should use the more cautious advice.";
}

function renderAssistant() {
  return `<section class="card assistant-card rise"><div class="card-head"><div><span class="eyebrow">VAYRA assistant</span><h2>Ask about today’s air</h2></div></div>
    <div class="chat-list">${chatMessages.map((m) => `<div class="bubble bubble-${m.role}">${m.role==="assistant"?'<span class="bubble-avatar">V</span>':""}<p>${m.text}</p></div>`).join("")}</div>
    <div class="chips"><button type="button" data-question="Is it safe to exercise outdoors?">Exercise outdoors?</button><button type="button" data-question="How should I plan my commute?">Plan commute</button><button type="button" data-question="Do I need a mask?">Do I need a mask?</button></div>
    <form class="chat-form"><input name="chat" placeholder="Ask about this location..." autocomplete="off"/><button type="submit">Ask</button></form>
  </section>`;
}

function render() {
  document.getElementById("root").innerHTML = `<div class="app"><div class="aurora"></div><main class="shell">
    <header class="topbar">
      <a class="brand" href="#" aria-label="VAYRA AI home"><span class="brand-mark"><svg viewBox="0 0 64 64" fill="none"><path d="M14 40c8-14 14-20 18-20s10 6 18 20" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M24 31c3 5 5 8 8 8s5-3 8-8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></span><span><strong>VAYRA</strong><em>AI</em><small>Urban Air Quality Assistant</small></span></a>
      <div class="topbar-actions"><span class="live-pill"><i class="live-dot"></i>LIVE DATA</span>
        <div class="search"><span class="search-icon">${icon("search")}</span><input id="place-search" placeholder="Search city..." autocomplete="off"/></div>
        <button class="icon-btn" id="locate-btn" aria-label="Use current location" title="Use current location">${icon("location")}</button>
        <button class="icon-btn" id="refresh-btn" aria-label="Refresh data" title="Refresh data">${refreshing?'<span class="search-spinner"></span>':icon("refresh")}</button>
      </div>
    </header>
    ${error ? `<div class="error-banner">${error}</div>` : ""}
    <div class="hero">${renderDial()}${renderAnalysis()}</div>
    ${renderAlerts()}
    <div class="grid-two">${renderForecast()}${renderPollutants()}</div>
    ${renderHealth()}
    <div class="grid-two">${renderAssistant()}<section class="card rise"><div class="card-head"><div><span class="eyebrow">Location details</span><h2>${place.name}</h2></div></div><p class="analysis-body"><p>${place.region ? place.region + ", " : ""}${place.country || ""}</p></p><div class="sources"><span class="eyebrow">Coordinates</span><p class="source-note">${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}</p></div></section></div>
    <footer class="footer"><div><strong>VAYRA AI</strong><span>Before the pollution becomes a health emergency.</span></div><div class="footer-meta"><span>Data: Open-Meteo Air Quality (CAMS)</span><span>Guidelines: WHO 2021 · AQI: US EPA</span><span>Not a substitute for medical advice</span></div></footer>
  </main></div>`;
  bindEvents();
}

function bindEvents() {
  document.getElementById("refresh-btn")?.addEventListener("click", load);
  document.getElementById("locate-btn")?.addEventListener("click", () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      place = { name: "My Location", region: "Local area", country: "", latitude: coords.latitude, longitude: coords.longitude };
      localStorage.setItem(PLACE_KEY, JSON.stringify(place));
      await load();
    });
  });
  const search = document.getElementById("place-search");
  search?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    const query = search.value.trim();
    if (query.length < 2) return;
    searchTimer = setTimeout(() => searchPlaces(query), 350);
  });
  document.querySelectorAll("[data-persona]").forEach((button) => button.addEventListener("click", () => { persona = button.dataset.persona; render(); }));
  document.querySelectorAll("[data-question]").forEach((button) => button.addEventListener("click", () => sendChat(button.dataset.question)));
  document.querySelector(".chat-form")?.addEventListener("submit", (event) => {
    event.preventEvent = true;
    event.preventDefault();
    const input = event.currentTarget.elements.chat;
    if (input.value.trim()) sendChat(input.value.trim());
  });
}

async function searchPlaces(query) {
  const input = document.getElementById("place-search");
  if (!input) return;
  try {
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`);
    const json = await response.json();
    if (!json.results?.length) return;
    const old = document.querySelector(".search-results");
    old?.remove();
    const list = document.createElement("ul");
    list.className = "search-results";
    list.innerHTML = json.results.map((r, i) => `<li><button type="button" data-result="${i}"><span class="result-name">${r.name}</span><span class="result-meta">${[r.admin1, r.country].filter(Boolean).join(", ")}</span></button></li>`).join("");
    input.parentElement.appendChild(list);
    list.querySelectorAll("[data-result]").forEach((button) => button.addEventListener("click", async () => {
      const r = json.results[Number(button.dataset.result)];
      place = { name: r.name, region: r.admin1 || "", country: r.country || "", latitude: r.latitude, longitude: r.longitude };
      localStorage.setItem(PLACE_KEY, JSON.stringify(place));
      list.remove();
      await load();
    }));
  } catch {}
}

function sendChat(text) {
  chatMessages.push({ role: "user", text });
  chatMessages.push({ role: "assistant", text: chatReply(text) });
  if (chatMessages.length > 10) chatMessages.splice(0, chatMessages.length - 10);
  render();
  requestAnimationFrame(() => {
    const list = document.querySelector(".chat-list");
    if (list) list.scrollTop = list.scrollHeight;
  });
}

async function load() {
  refreshing = true;
  error = "";
  render();
  try {
    data = await fetchAir(place);
  } catch (err) {
    error = err.message || "Unable to load live air-quality data.";
  } finally {
    loading = false;
    refreshing = false;
    render();
  }
}

load();
