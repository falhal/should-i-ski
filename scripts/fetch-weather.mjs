// Builds data.json: an hourly forecast snapshot for every resort in resorts.json.
// Main source: MET Norway Locationforecast (api.met.no), per resort, top and base altitude.
// Support: Open-Meteo for snow depth and the past 24 hours, and as a backup if MET fails.
// Run: node scripts/fetch-weather.mjs [output-file]
import fs from "node:fs/promises";

const OUT = process.argv[2] || "data.json";
const resorts = JSON.parse(await fs.readFile("resorts.json", "utf8"));
const VARS = ["temperature_2m", "snowfall", "rain", "wind_speed_10m", "wind_gusts_10m", "cloud_cover", "snow_depth"];
// MET requires an identifying User-Agent with a way to reach the app's owner.
const UA = "ShouldISki/1.0 " + (process.env.GITHUB_REPOSITORY ? "https://github.com/" + process.env.GITHUB_REPOSITORY : "(personal project)");
const r1 = x => (x == null || Number.isNaN(x) ? null : Math.round(x * 10) / 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// "2026-12-02T14:00" in Oslo time, the same format Open-Meteo uses with timezone=Europe/Oslo
const osloFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
function osloKey(ms) {
  const p = Object.fromEntries(osloFmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
}

async function openMeteo() {
  const twice = k => resorts.flatMap(r => [r[k], r[k]]).join(",");
  const el = resorts.flatMap(r => [r.top, r.base]).join(",");
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + twice("lat") + "&longitude=" + twice("lon") + "&elevation=" + el +
    "&hourly=" + VARS.join(",") + "&wind_speed_unit=ms&timezone=Europe%2FOslo&past_days=1&forecast_days=5";
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("Open-Meteo HTTP " + res.status);
  let j = await res.json();
  if (!Array.isArray(j)) j = [j];
  const out = {};
  resorts.forEach((r, i) => { out[r.id] = { time: j[2 * i].hourly.time, top: pick(j[2 * i].hourly), base: pick(j[2 * i + 1].hourly) }; });
  return out;
}
const pick = h => Object.fromEntries(VARS.map(v => [v, (h[v] || []).map(r1)]));

// One MET forecast turned into { "YYYY-MM-DDTHH:00": {temperature_2m, ...} } for every hour.
// MET gives 1-hour steps for about 2.5 days, then 6-hour steps; those are spread out per hour.
async function met(lat, lon, alt) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&altitude=${Math.round(alt)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("MET HTTP " + res.status);
  const ts = (await res.json()).properties.timeseries;
  const hours = {};
  for (let i = 0; i < ts.length; i++) {
    const a = ts[i], b = ts[i + 1];
    const t0 = Date.parse(a.time), d0 = a.data.instant.details;
    const step = b ? Math.round((Date.parse(b.time) - t0) / 36e5) : 1;
    const precip = a.data.next_1_hours?.details?.precipitation_amount ??
      (a.data.next_6_hours ? a.data.next_6_hours.details.precipitation_amount / 6 : null);
    const d1 = b ? b.data.instant.details : d0;
    for (let k = 0; k < Math.max(1, Math.min(step, 6)); k++) {
      const f = step > 1 ? k / step : 0, lerp = key => d0[key] == null ? null : d0[key] + ((d1[key] ?? d0[key]) - d0[key]) * f;
      const temp = lerp("air_temperature"), wind = lerp("wind_speed");
      const gust = lerp("wind_speed_of_gust") ?? (wind == null ? null : wind * 1.6);
      // 1 mm of water is roughly 1 cm of fresh snow; below +0.5 °C we count it as snow
      const snow = precip != null && temp != null && temp <= 0.5 ? precip : 0;
      const rain = precip != null && temp != null && temp > 0.5 ? precip : 0;
      hours[osloKey(t0 + k * 36e5)] = { temperature_2m: r1(temp), wind_speed_10m: r1(wind), wind_gusts_10m: r1(gust), cloud_cover: r1(lerp("cloud_area_fraction")), snowfall: r1(snow), rain: r1(rain) };
    }
  }
  return hours;
}

let om = null;
try { om = await openMeteo(); console.log("Open-Meteo: ok"); } catch (e) { console.log("Open-Meteo failed:", e.message); }

const resortsOut = {};
let metOk = 0;
for (const r of resorts) {
  let top = null, base = null;
  try { top = await met(r.lat, r.lon, r.top); await sleep(250); base = await met(r.lat, r.lon, r.base); await sleep(250); metOk++; }
  catch (e) { console.log(`MET failed for ${r.name}:`, e.message); }
  const o = om?.[r.id];
  if (!top && !o) continue;
  // Timeline: Open-Meteo's (includes yesterday), or MET's hours if Open-Meteo is missing.
  const time = o ? o.time.slice() : Object.keys(top).sort();
  const blank = () => Object.fromEntries(VARS.map(v => [v, time.map(() => null)]));
  const T = o ? o.top : blank(), B = o ? o.base : blank();
  if (top) time.forEach((t, i) => {
    for (const [src, dst] of [[top, T], [base, B]]) {
      const h = src[t]; if (!h) continue;
      for (const v of Object.keys(h)) if (h[v] != null) dst[v][i] = h[v];
    }
  });
  resortsOut[r.id] = { time, top: T, base: B };
}

if (!Object.keys(resortsOut).length) { console.log("No data from any source; data.json not written."); process.exit(0); }
await fs.writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), sources: { met: metOk, openMeteo: !!om }, resorts: resortsOut }));
console.log(`Wrote ${OUT}: ${Object.keys(resortsOut).length} resorts, MET ok for ${metOk}.`);
