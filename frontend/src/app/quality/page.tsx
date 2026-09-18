import type { Metadata } from "next";
import Link from "next/link";
import { FreshnessTag, PageHead, Unavailable } from "@/components/bits";
import { api, type Quality } from "@/lib/api";
import { CLASS_LABEL, int, localDate, pct } from "@/lib/format";

export const metadata: Metadata = { title: "Data quality" };

export default async function QualityPage() {
  const q = await api<Quality>("/quality", 15000);
  return (
    <>
      <PageHead
        title="Data quality"
        lede="Readings are flagged valid, suspect or invalid when they arrive. Invalid readings are kept with their raw
        value for audit, and left out of every statistic and model."
      />
      {!q.ok ? <Unavailable what="Quality data" error={q.error} /> : (
        <>
          <section className="section">
            <div className="section__head">
              <h2>By station</h2>
              <p className="section__note">Completeness = hours with a valid reading ÷ hours between first and last record.</p>
            </div>
            <div className="table-wrap" tabIndex={0}>
              <table>
                <thead><tr><th>Station</th><th>Class</th><th className="num">Readings</th><th className="num">Suspect</th><th className="num">Invalid</th><th className="num">Completeness</th><th>Span</th><th>Status</th></tr></thead>
                <tbody>
                  {q.data.stations.map((s) => (
                    <tr key={s.station_id}>
                      <td><Link href={`/stations/${s.station_id}`}>{s.name}</Link></td>
                      <td>{CLASS_LABEL[s.sensor_class]}</td>
                      <td className="num">{int(s.readings)}</td>
                      <td className="num">{int(s.suspect)}</td>
                      <td className="num">{int(s.invalid)}</td>
                      <td className="num">{pct(s.hourly_completeness)}</td>
                      <td>{localDate(s.first_utc)} to {localDate(s.last_utc)}</td>
                      <td><FreshnessTag f={s.freshness} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="section prose">
            <h2>Flag rules</h2>
            <p>
              A reading is invalid when its value is missing, unparseable or not finite (NaN or infinity), when its
              timestamp has no UTC offset, when its unit is unknown or cannot be converted without temperature and
              pressure, when it is a sentinel (-90 or below), a negative below the noise floor, or above a physical
              ceiling (1000 µg/m³ for PM2.5). When at least a tenth of a sensor&rsquo;s readings on one UTC day are above
              that ceiling, the rest of that sensor&rsquo;s day is invalid too.
            </p>
            <p>
              Small negative PM values (-5 to 0 µg/m³) are suspect: reference instruments can report them near zero.
              They are kept, and clipped to zero only when averaging. Zero is a reading, not a missing value.
            </p>
            <p>
              A sensor and timestamp pair is stored once. If the source later changes the value or the unit, the row is
              updated, the change counts as a revision, and the ingestion run that made it is recorded. Pattern checks
              that need history (stuck sensors, spikes, drift) run separately: see <Link href="/anomalies">anomalies</Link>.
            </p>
          </section>
        </>
      )}
    </>
  );
}
