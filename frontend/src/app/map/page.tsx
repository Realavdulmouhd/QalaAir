import type { Metadata } from "next";
import { PageHead, Unavailable } from "@/components/bits";
import { StationMap } from "@/components/StationMap";
import { api, type StationCollection } from "@/lib/api";

export const metadata: Metadata = { title: "Map" };

export default async function MapPage() {
  const st = await api<StationCollection>("/stations");
  return (
    <>
      <PageHead
        title="Map of stations"
        lede="Every point is a real station at the coordinates its operator reports. Blank parts of the map have
        no measurement in QalaAir's data. Nothing is filled in between points."
      />
      <div className="section">
        {st.ok ? <StationMap data={st.data} /> : <Unavailable what="Station data" error={st.error} />}
      </div>
    </>
  );
}
