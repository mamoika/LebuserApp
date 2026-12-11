import { Fragment, useState, useEffect, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n/index.js';
import { useAppData } from '../hooks/useAppData';
import DataError from './DataError';
import { getRouteColorByIndex } from '../lib/visualSystem';
import { buildGoogleMapsRouteSegments } from '../lib/googleMapsRoute';
import { AlertTriangle, Eye, EyeOff, LocateFixed, Navigation } from 'lucide-react';
import { Button } from '@holakirr/snow-ui';

const BASE_LAT = 52.7229319;
const BASE_LNG = 15.2520164;

function makeClientIcon(num, color) {
  return L.divIcon({
    className: '',
    html: `<div style="
      background:${color};
      color:#fff;
      width:28px;height:28px;
      border-radius:50%;
      display:flex;align-items:center;justify-content:center;
      font-weight:700;font-size:11px;
      border:2.5px solid #fff;
      box-shadow:0 2px 8px rgba(0,0,0,0.25);
      transform:translate(-50%,-50%);
    ">${num}</div>`,
    iconSize: [0, 0],
  });
}

function makeBaseIcon() {
  return L.divIcon({
    className: '',
    html: `<div style="
      background:#fff;
      color:#1C1C1E;
      padding:5px 10px;
      border-radius:20px;
      font-weight:700;font-size:11px;
      border:2.5px solid #007AFF;
      white-space:nowrap;
      transform:translate(-50%,-50%);
      box-shadow:0 3px 12px rgba(0,0,0,0.2);
      display:flex;align-items:center;gap:4px;
    ">🏢 ${i18n.t('map.base')}</div>`,
    iconSize: [0, 0],
  });
}

function makeUserIcon() {
  return L.divIcon({
    className: '',
    html: `<div style="
      width:16px;height:16px;
      background:#007AFF;
      border-radius:50%;
      border:3px solid #fff;
      box-shadow:0 0 0 3px rgba(0,122,255,0.3), 0 2px 8px rgba(0,0,0,0.2);
      transform:translate(-50%,-50%);
    "></div>`,
    iconSize: [0, 0],
  });
}

// Komponent do automatycznego dopasowania widoku do markerów.
// Realtime odświeża dane co chwilę (np. zmiana statusu prania), co bez tej
// blokady wywoływało nowe fitBounds() w trakcie animacji poprzedniego —
// nakładające się animacje Leaflet potrafią zostawić marker bez _leaflet_pos
// i wywalić się przy kolejnej klatce ("undefined is not an object").
function MapViewport({ positions }) {
  const map = useMap();
  const lastBoundsRef = useRef(null);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => map.invalidateSize({ debounceMoveend: true }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    if (!positions || positions.length === 0) return;
    if (positions.length === 1) {
      map.setView(positions[0], 11);
      return;
    }
    const bounds = L.latLngBounds(positions);
    if (lastBoundsRef.current?.equals(bounds)) return;
    lastBoundsRef.current = bounds;
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
  }, [map, positions]);
  return null;
}

export default function MapView() {
  const { t } = useTranslation();
  const { clients, routes, loading, error, refetch } = useAppData();
  const [hiddenRoutes, setHiddenRoutes] = useState(new Set());
  const [initialized, setInitialized] = useState(false);
  const [userPos, setUserPos] = useState(null);
  const mapRef = useRef(null);

  useEffect(() => {
    if (routes.length > 0 && !initialized) {
      // Domyślnie wszystkie punkty/trasy są wyłączone — kierowca/użytkownik sam włącza trasy, które chce zobaczyć.
      setHiddenRoutes(new Set(routes.map(r => r.id)));
      setInitialized(true);
    }
  }, [routes, initialized]);

  const sortedRoutes = [...routes].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const toggleRoute = (routeId) => {
    setHiddenRoutes(prev => {
      const next = new Set(prev);
      next.has(routeId) ? next.delete(routeId) : next.add(routeId);
      return next;
    });
  };

  const showAllRoutes = () => {
    setHiddenRoutes(new Set());
  };

  const hideAllRoutes = () => {
    setHiddenRoutes(new Set(routes.map(r => r.id)));
  };

  const cartoApiKey = import.meta.env.VITE_CARTO_API_KEY || 'cb1_3jck_1_46a1edaa88c066115549f5d1';
  const tileUrl = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoApiKey}`;

  // Pozycje do FitBounds — uwzględniamy tylko klientów z aktualnie włączonych tras.
  const visibleClients = useMemo(
    () => clients.filter(c => !hiddenRoutes.has(c.route_id) && c.lat && c.lng),
    [clients, hiddenRoutes],
  );
  const allPositions = useMemo(() => [
    [BASE_LAT, BASE_LNG],
    ...visibleClients.map(c => [c.lat, c.lng]),
  ], [visibleClients]);

  if (loading) return <div className="loader">{t('schedule.loadingData')}</div>;
  if (error) return <DataError onRetry={refetch} />;

  const missingGpsCount = clients.filter(c => !c.lat || !c.lng).length;

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="snow">
        <header className="transport-page-header">
          <div className="transport-page-toolbar flex-wrap">
            <div className="min-w-0">
              <h1 className="transport-page-title">{t('pages.map.title')}</h1>
              <p className="transport-page-subtitle">{t('pages.map.subtitle')}</p>
            </div>
            <div className="transport-page-actions flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="md"
                onClick={showAllRoutes}
                startContent={<Eye size={15} aria-hidden="true" />}
              >
                {t('map.showAll')}
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={hideAllRoutes}
                startContent={<EyeOff size={15} aria-hidden="true" />}
              >
                {t('map.hideAll')}
              </Button>
            </div>
          </div>
        </header>

        {/* Filtry tras: kropka zawsze w kolorze trasy; włączona trasa ma kolorowe tło. */}
        <div className="flex flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]">
          {sortedRoutes.map((route, i) => {
            const color = getRouteColorByIndex(i);
            const hidden = hiddenRoutes.has(route.id);
            const routeClients = clients
              .filter(c => c.route_id === route.id && c.lat && c.lng)
              .sort((a, b) => a.sort_order - b.sort_order);
            const routeSegments = buildGoogleMapsRouteSegments(
              { lat: BASE_LAT, lng: BASE_LNG },
              routeClients,
            );
            const hasGps = routeClients.length > 0;
            if (!hasGps) return null;
            return (
              <div
                key={route.id}
                className={`inline-flex shrink-0 items-center rounded-full transition-colors ${hidden ? 'bg-black-4' : ''}`}
                style={hidden ? undefined : { background: `${color}1A`, boxShadow: `inset 0 0 0 1.5px ${color}` }}
              >
                <button
                  type="button"
                  onClick={() => toggleRoute(route.id)}
                  aria-pressed={!hidden}
                  className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold transition-colors focus-ring ${hidden ? 'text-text-secondary hover:bg-black-4' : 'text-black'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`size-2.5 shrink-0 rounded-full ${hidden ? 'opacity-50' : ''}`}
                    style={{ background: color }}
                  />
                  {route.name}
                </button>
                {!hidden && (
                  <div
                    role="group"
                    aria-label={t('map.googleMapsRouteParts', { count: routeSegments.length })}
                    className="-ms-1 flex items-center gap-0.5 pe-1"
                  >
                    {routeSegments.map((segment, segmentIndex) => {
                      const partNumber = segmentIndex + 1;
                      const multipleParts = routeSegments.length > 1;
                      const title = multipleParts
                        ? t('map.navigateRoutePart', {
                            part: partNumber,
                            count: routeSegments.length,
                            first: segment.firstStopNumber,
                            last: segment.lastStopNumber,
                          })
                        : t('map.navigateFullRoute');

                      return (
                        <a
                          key={segment.url}
                          href={segment.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={title}
                          aria-label={title}
                          className="inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full bg-background-1 px-1.5 text-12 font-semibold text-black no-underline shadow-1 transition-colors hover:bg-white-80 focus-ring"
                        >
                          <Navigation size={13} aria-hidden="true" style={{ color }} />
                          {multipleParts && <span className="tabular-nums">{partNumber}/{routeSegments.length}</span>}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mapa (bez klasy `snow` — zawężony reset nie może dotykać DOM-u Leafleta) */}
      <div className="relative min-h-[min(320px,40dvh)] flex-1 overflow-hidden rounded-20 inset-ring-[0.5px] inset-ring-black-20">
        <MapContainer
          ref={mapRef}
          center={[BASE_LAT, BASE_LNG]}
          zoom={10}
          className="absolute inset-0"
          zoomControl={true}
        >
          <TileLayer
            url={tileUrl}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/attributions">CARTO</a>'
          />

          <MapViewport positions={allPositions} />

          {/* Marker bazy */}
          <Marker position={[BASE_LAT, BASE_LNG]} icon={makeBaseIcon()}>
            <Popup>
              <strong>🏢 LEBUSER – {t('map.base')}</strong><br />
              {BASE_LAT.toFixed(6)}, {BASE_LNG.toFixed(6)}
            </Popup>
          </Marker>

          {/* Markery i polyline dla każdej trasy */}
          {sortedRoutes.map((route, routeIndex) => {
            if (hiddenRoutes.has(route.id)) return null;
            const color = getRouteColorByIndex(routeIndex);
            const routeClients = clients
              .filter(c => c.route_id === route.id && c.lat && c.lng)
              .sort((a, b) => a.sort_order - b.sort_order);

            if (routeClients.length === 0) return null;

            const polyPoints = [
              [BASE_LAT, BASE_LNG],
              ...routeClients.map(c => [c.lat, c.lng]),
            ];

            return (
              <Fragment key={route.id}>
                <Polyline
                  positions={polyPoints}
                  pathOptions={{ color, weight: 3.5, opacity: 0.75, dashArray: null }}
                />
                {routeClients.map((client, idx) => (
                  <Marker
                    key={client.id}
                    position={[client.lat, client.lng]}
                    icon={makeClientIcon(idx + 1, color)}
                  >
                    <Popup>
                      <strong>{client.name}</strong><br />
                      {route.name}<br />
                      <span style={{ color: '#888', fontSize: '11px' }}>
                        {Number(client.lat).toFixed(5)}, {Number(client.lng).toFixed(5)}
                      </span>
                      <div style={{ marginTop: '10px' }}>
                        <a 
                          href={`https://www.google.com/maps/dir/?api=1&destination=${client.lat},${client.lng}`} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          style={{ display: 'inline-block', background: '#34C759', color: '#fff', padding: '6px 12px', borderRadius: '8px', textDecoration: 'none', fontSize: '12px', fontWeight: 600, boxShadow: '0 2px 8px rgba(52,199,89,0.3)' }}
                        >
                          📍 {t('course.navigate')}
                        </a>
                      </div>
                    </Popup>
                  </Marker>
                ))}
              </Fragment>
            );
          })}

          {/* Marker użytkownika */}
          {userPos && (
            <Marker position={[userPos.lat, userPos.lng]} icon={makeUserIcon()}>
              <Popup>📍 {t('map.yourLocation')}</Popup>
            </Marker>
          )}

        </MapContainer>

        <UserLocationButton mapRef={mapRef} onLocate={setUserPos} />
      </div>

      {missingGpsCount > 0 && (
        <div className="snow flex items-center gap-2 text-[13px] text-text-secondary">
          <AlertTriangle size={15} aria-hidden="true" className="shrink-0 text-[color-mix(in_srgb,var(--color-orange),var(--color-black)_30%)]" />
          <span>{t('map.missingGps', { count: missingGpsCount })}</span>
        </div>
      )}
    </div>
  );
}

// Przycisk pozostaje poza DOM-em zarządzanym przez Leaflet; mapę obsługuje przez ref.
function UserLocationButton({ mapRef, onLocate }) {
  const { t } = useTranslation();
  return (
    <div className="snow absolute bottom-6 end-3 z-[1000]">
      <Button
        variant="filled"
        size="md"
        className="h-11 rounded-full px-4 font-semibold shadow-glass-2"
        onClick={() => {
          const map = mapRef.current;
          if (!map) return;
          map.locate({ maxZoom: 14 });
          map.once('locationfound', e => {
            onLocate(e.latlng);
            map.setView(e.latlng, 14);
          });
          map.once('locationerror', () => alert(t('map.locationDenied')));
        }}
        startContent={<LocateFixed size={17} aria-hidden="true" />}
      >
        {t('map.myLocation')}
      </Button>
    </div>
  );
}
