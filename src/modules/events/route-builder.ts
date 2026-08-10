/**
 * Gera trajeto com pontos de referência a cada 1 km (Largada → Km N → Chegada).
 * Usado no seed e pode ser reutilizado pelos services.
 */

export type RouteWaypoint = {
  km: number;
  name: string;
  lat: number;
  lng: number;
};

export type RoutePoint = { lat: number; lng: number };

export function buildOrlaRoute(params: {
  startLat: number;
  startLng: number;
  distanceKm: number;
  outAndBack?: boolean;
}): { waypoints: RouteWaypoint[]; coordinates: RoutePoint[] } {
  const total = Math.max(0, Math.round(params.distanceKm));
  const outAndBack = params.outAndBack ?? true;
  const lat0 = params.startLat;
  const kmToLat = 1 / 111;
  const kmToLng = 1 / (111 * Math.cos((lat0 * Math.PI) / 180));
  const dirLat = 0.35;
  const dirLng = 0.94;

  const pointOnRoad = (kmOnRoad: number): RoutePoint => ({
    lat: params.startLat + kmOnRoad * kmToLat * dirLat,
    lng: params.startLng + kmOnRoad * kmToLng * dirLng,
  });

  const positionInRace = (kmRace: number): number => {
    if (!outAndBack || total <= 0) return kmRace;
    const half = total / 2;
    if (kmRace <= half) return kmRace;
    return total - kmRace;
  };

  if (total <= 0) {
    const p = { lat: params.startLat, lng: params.startLng };
    return {
      waypoints: [
        { km: 0, name: 'Largada', ...p },
        { km: 0, name: 'Chegada', ...p },
      ],
      coordinates: [p],
    };
  }

  const waypoints: RouteWaypoint[] = [];
  for (let km = 0; km <= total; km += 1) {
    const point = pointOnRoad(positionInRace(km));
    const name =
      km === 0 ? 'Largada' : km === total ? 'Chegada' : `Km ${km}`;
    waypoints.push({ km, name, lat: point.lat, lng: point.lng });
  }

  const coordinates: RoutePoint[] = [];
  const step = 0.25;
  for (let km = 0; km <= total + 1e-9; km += step) {
    const k = Math.min(total, Number(km.toFixed(2)));
    coordinates.push(pointOnRoad(positionInRace(k)));
  }

  return { waypoints, coordinates };
}
