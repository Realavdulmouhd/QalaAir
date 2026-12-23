import type { Metadata } from "next";
import { AqiChip, FreshnessTag, PageHead, Unavailable } from "@/components/bits";
import { api, type Source } from "@/lib/api";
import { localDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Sources and method" };

const AQI_ROWS = [
  ["good", "Good", "0.0 to 9.0", "0 to 50"],
  ["moderate", "Moderate", "9.1 to 35.4", "51 to 100"],
  ["unhealthy_sensitive", "Unhealthy for sensitive groups", "35.5 to 55.4", "101 to 150"],
  ["unhealthy", "Unhealthy", "55.5 to 125.4", "151 to 200"],
  ["very_unhealthy", "Very unhealthy", "125.5 to 225.4", "201 to 300"],
  ["hazardous", "Hazardous", "225.5 and above", "301 to 500"],
] as const;
export default async function Sources() {
  const s = await api<Source[]>("/sources");
  return (
    <>
      <PageHead
        title="Sources and method"
        lede="The register of data sources, the scale used for categories, and what this data cannot tell you."
      />

      <section className="section" aria-labelledby="reg">
        <h2 id="reg">Data source register</h2>
        {!s.ok ? <Unavailable what="The register" error={s.error} /> : (
          <div className="table-wrap" tabIndex={0} style={{ marginTop: "1rem" }}>
            <table>
              <thead><tr><th>Source</th><th>Provider</th><th>Licence</th><th>Attribution</th><th>Status</th><th>Newest</th></tr></thead>
              <tbody>
                {s.data.map((x) => (
                  <tr key={x.id}>
                    <td><a href={x.url} rel="noopener noreferrer">{x.name}</a><br /><span style={{ color: "var(--ink-3)" }}>{x.notes}</span></td>
                    <td>{x.provider}</td><td>{x.license}</td><td>{x.attribution}</td>
                    <td><FreshnessTag f={x.freshness} /></td><td>{localDateTime(x.freshness.last_observation_utc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="section prose" aria-labelledby="not">
        <h2 id="not">Sources considered and not yet used</h2>
        <div className="table-wrap" tabIndex={0}>
          <table>
            <thead><tr><th>Source</th><th>What it offers</th><th>Why it is not used yet</th></tr></thead>
            <tbody>
              <tr><td>OpenAQ API v3</td><td>Live measurements for the same monitors</td><td>Needs an API key and server network access; planned as the live feed</td></tr>
              <tr><td>Kazhydromet monitoring posts</td><td>Official automatic stations</td><td>Figures appear in bulletins and apps, but no documented open API was found</td></tr>
              <tr><td>Bureau of National Statistics</td><td>Annual city means of PM2.5 and PM10</td><td>Too coarse for forecasting; useful for long-term context</td></tr>
              <tr><td>Open-Meteo, ERA5, CAMS</td><td>Weather forecasts and reanalysis</td><td>Not connected; would allow forecast-time weather inputs</td></tr>
              <tr><td>WAQI, IQAir</td><td>Aggregated air-quality feeds</td><td>Their own terms; not suitable as primary sources</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="section prose" aria-labelledby="aqi-h" id="aqi">
        <h2 id="aqi-h">Air quality categories</h2>
        <p>
          QalaAir uses the <b>US EPA Air Quality Index for PM2.5, as revised in 2024</b>. The only reference-grade PM2.5
          feed QalaAir holds is a U.S. Department of State monitor that AirNow already reports on this scale, so a
          category here matches what that monitor&rsquo;s users see elsewhere. Categories apply to 24-hour means; for the
          latest hours the EPA NowCast is used. Scales are never mixed: WHO 2021 guideline levels (PM2.5: 15 µg/m³ for
          24 hours, 5 µg/m³ annual) appear only as reference lines. Kazakhstan&rsquo;s national hygienic standards
          (Order KR DSM-70 of 2022, amended 2025) are a different instrument, maximum permissible concentrations; their
          PM2.5 values will be shown once confirmed from the official text.
        </p>
        <div className="table-wrap" tabIndex={0}>
          <table>
            <thead><tr><th>Category</th><th className="num">24-h PM2.5, µg/m³</th><th className="num">AQI</th></tr></thead>
            <tbody>
              {AQI_ROWS.map(([k, l, c, i]) => <tr key={k}><td><AqiChip category={k} label={l} /></td><td className="num">{c}</td><td className="num">{i}</td></tr>)}
            </tbody>
            <caption>Breakpoints as published by US EPA, effective May 2024. Verify against the current AirNow Technical Assistance Document before reuse.</caption>
          </table>
        </div>
      </section>

      <section className="section prose" aria-labelledby="public">
        <h2 id="public">Reading PM2.5</h2>
        <p>
          PM2.5 is the mass of airborne particles smaller than 2.5 micrometres in a cubic metre of air. In Almaty,
          published studies link the winter peaks to coal burning for heat and power and to cold, still air that keeps
          smoke near the ground. QalaAir reports what was measured; it does not give medical advice. For health guidance
          follow your doctor and official public-health authorities.
        </p>
      </section>

      <section className="section prose" aria-labelledby="limits" id="forecast">
        <h2 id="limits">Limits</h2>
        <p>
          One reference-grade PM2.5 monitor covers the city. The low-cost network is denser but uncorrected, and several
          units failed in 2024 and 2025, reporting 1,500 to 3,000 µg/m³ for months; those days are flagged invalid and
          never shown as pollution. One low-cost unit (AirGradient, OpenAQ location 3243331) also reports PM10, which the
          API serves but no page charts yet. The data holds no gas pollutants (NO₂, O₃, SO₂, CO), so none are shown.
        </p>
        <p>
          The public archive copy ends in November 2025 for the reference monitor and February 2026 for the low-cost
          network, and every page shows the age of what it displays. The reference monitor reported only 37% to 39% of
          hours in 2021 and 2022; gaps are shown as gaps. Archive timestamps carry an explicit UTC offset and are stored
          in UTC. Kazakhstan moved from UTC+6 to UTC+5 in March 2024, and conversions handle both.
        </p>
        <p>
          Forecasts were tested on one 16-month period. Skill over persistence is modest at a 1-day lead and larger at 2
          and 3 days. Across models the 80% intervals held 84% to 89% of outcomes in the test period overall, but only
          64% to 73% in winter (December to February), when errors are largest. Winter intervals are too narrow.
        </p>
        <p>
          Weather comes from one synoptic station, Almaty city (WMO 36870, 851 m above sea level, 2.2 km south
          of the reference monitor), reporting every 3 hours. Precipitation is almost never reported, so it is not used. A
          spike that only one sensor saw may be a local source or a fault; QalaAir does not guess which.
        </p>
      </section>
    </>
  );
}
