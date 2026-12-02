# Should I Ski?

A free website that gives Norway's alpine ski resorts a go-score out of 100 for today and the next three days, based on the weather forecast.

## How it works

- `index.html` is the whole app (design, scoring and favourites).
- `resorts.json` is the list of resorts. To add one, copy a line and change the values:
  - `id`: short unique name without spaces, e.g. `"lifjell"`
  - `lat`, `lon`: position of the ski area (right-click the spot in Google Maps to copy it)
  - `base`, `top`: height in metres of the lowest and highest lift
  - `web`: the resort's website
- `scripts/fetch-weather.mjs` runs on GitHub every hour. It gets the forecast from MET Norway, plus snow depth and the past 24 hours from Open-Meteo, and saves it as `data.json` on the site, so visitors don't call the weather services themselves.
- `.github/workflows/deploy.yml` runs that script and publishes the site to GitHub Pages every hour and whenever you change something.

If the hourly file is missing, the page fetches the forecast itself, and if that fails too, it shows clearly labelled sample data.

## Data and credits

- Forecast: MET Norway, api.met.no (CC BY 4.0)
- Snow depth and recent hours: Open-Meteo.com (CC BY 4.0). Its free plan is for non-commercial use only. If the site ever earns money, replace this source or get an Open-Meteo plan.
- Resort positions and heights are approximate.

## Note

GitHub pauses scheduled jobs in a repository with no activity for 60 days. If the forecast stops updating, open the Actions tab and re-enable the workflow, or make any small change to the repository.
