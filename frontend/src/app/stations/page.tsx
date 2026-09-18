import type { Metadata } from "next";
import Link from "next/link";
import { FreshnessTag, PageHead, Unavailable } from "@/components/bits";
import { api, type StationCollection } from "@/lib/api";
import { CLASS_LABEL, int, localDate } from "@/lib/format";

export const metadata: Metadata = { title: "Stations" };

export default async function Stations() {
  const st = await api<StationCollection>("/stations");
  return (
    <>
      <PageHead
        title="Stations"
        lede="One reference-grade monitor, a network of low-cost sensors, and the Almaty city weather station (WMO 36870). Providers
        marked unverified come from a public list and are not yet confirmed against the OpenAQ API."
      />
      {!st.ok ? <Unavailable what="The station list" error={st.error} /> : (
        <div className="section table-wrap" tabIndex={0}>
          <table>
            <thead>
              <tr><th>Station</th><th>Class</th><th>Provider</th><th className="num">Records</th><th>From</th><th>To</th><th>Status</th><th className="num">Lat, lon</th></tr>
            </thead>
            <tbody>
              {st.data.features.map(({ properties: p, geometry: g }) => (
                <tr key={p.id}>
                  <td>{p.sensor_class === "weather" ? p.name : <Link href={`/stations/${p.id}`}>{p.name}</Link>}</td>
                  <td>{CLASS_LABEL[p.sensor_class]}</td>
                  <td>{p.provider}{!p.provider_verified && <span className="tag tag--muted tag--plain" style={{ marginLeft: ".4rem" }}>unverified</span>}</td>
                  <td className="num">{int(p.observations)}</td>
                  <td>{localDate(p.first_observation_utc)}</td>
                  <td>{localDate(p.freshness.last_observation_utc)}</td>
                  <td><FreshnessTag f={p.freshness} /></td>
                  <td className="num">{g.coordinates[1].toFixed(4)}, {g.coordinates[0].toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
            <caption>Records count raw rows, including suspect and invalid ones. Low-cost sensors can report several rows per hour.</caption>
          </table>
        </div>
      )}
    </>
  );
}
