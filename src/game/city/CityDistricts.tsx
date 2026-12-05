import { destinations } from "@/content/destinations";
import type { DistrictId } from "@/content/types";
import { Beacon } from "@/world/scene/Landmarks";
import { LayoutProvider, type WorldLayout } from "@/world/scene/placement";
import { districtSite, registerCylinders } from "./layout";

/** Where each portfolio district is in the city (landmark entrance, Times Square or the park). */
export function cityPlacement(id: DistrictId) {
  const site = districtSite(id);
  return { position: site.position, viewpoint: site.viewpoint, lookHeight: 6 };
}

const CITY_LAYOUT: WorldLayout = {
  place: cityPlacement,
  register: (list) => registerCylinders(list.map((c) => ({ ...c, top: 4 }))),
};

/** Portfolio wayfinding in the city: light beams over every district. */
export function CityDistricts() {
  return (
    <LayoutProvider layout={CITY_LAYOUT}>
      {destinations
        .filter((d) => d.id !== "arrival")
        .map((d) => (
          <Beacon key={d.id} id={d.id} />
        ))}
    </LayoutProvider>
  );
}
