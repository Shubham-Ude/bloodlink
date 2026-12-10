import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import React, { useEffect, useRef } from 'react';
import { Lock, Radar } from 'lucide-react';

function offsetLatLng(lat, lng, distanceKm, bearingDeg) {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (distanceKm / 111.32) * Math.cos(rad);
  const dLng =
    (distanceKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(rad);
  return [lat + dLat, lng + dLng];
}

export default function RadarMap({
  request,
  eligibleMatches = [],
  tierRadiiKm = [5, 15, 35],
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  const coords = request?.location?.coordinates || [73.7582, 18.6458];
  const centerLat = Number(coords[1]);
  const centerLng = Number(coords[0]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [centerLat, centerLng],
      zoom: 12,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group || !request) return;

    group.clearLayers();
    map.setView([centerLat, centerLng], request.currentTier >= 2 ? 11 : 12);

    // Draw concentric radius tiers (largest first so inner rings stay clickable)
    [...tierRadiiKm]
      .map((r, idx) => ({ radiusKm: r, tier: idx + 1 }))
      .reverse()
      .forEach(({ radiusKm, tier }) => {
        const isCurrent = request.currentTier === tier;
        const isReached = request.currentTier >= tier;
        L.circle([centerLat, centerLng], {
          radius: radiusKm * 1000,
          color: isCurrent ? '#e11d48' : isReached ? '#4f46e5' : '#94a3b8',
          weight: isCurrent ? 2.5 : 1.5,
          dashArray: isReached ? undefined : '6 6',
          fillColor: isCurrent ? '#ffe4e6' : '#e0e7ff',
          fillOpacity: isCurrent ? 0.14 : isReached ? 0.06 : 0.02,
        })
          .bindTooltip(`Tier ${tier}: ${radiusKm} km`, { sticky: true })
          .addTo(group);
      });

    // Hospital origin marker
    L.circleMarker([centerLat, centerLng], {
      radius: 9,
      color: '#881337',
      weight: 2,
      fillColor: '#e11d48',
      fillOpacity: 1,
    })
      .bindPopup(
        `<strong>${request.hospitalName || 'Hospital'}</strong><br/>Request: ${
          request.bloodGroup
        } (${request.acceptedUnits}/${request.units} units)`
      )
      .addTo(group);

    // Plot eligible matches (anonymized distance-ring zone before acceptance, exact GPS after acceptance)
    eligibleMatches.forEach((m) => {
      if (!m.privacyRedacted && m.donorDetails?.location?.coordinates) {
        const [dLng, dLat] = m.donorDetails.location.coordinates;
        L.circleMarker([dLat, dLng], {
          radius: 8,
          color: '#065f46',
          weight: 2,
          fillColor: '#10b981',
          fillOpacity: 1,
        })
          .bindPopup(
            `<strong>${m.donorDetails.name}</strong> (${m.donorBloodGroup})<br/>Stage: ${
              m.fulfillmentStage || 'accepted'
            } • ${m.distanceKm} km<br/>Exact GPS unlocked`
          )
          .addTo(group);
      } else {
        const [anonLat, anonLng] = offsetLatLng(
          centerLat,
          centerLng,
          m.distanceKm,
          m.zoneAngleDeg ?? 45
        );
        L.circleMarker([anonLat, anonLng], {
          radius: 6,
          color: m.notified ? '#1d4ed8' : '#64748b',
          weight: 2,
          fillColor: m.notified ? '#60a5fa' : '#cbd5e1',
          fillOpacity: 0.9,
        })
          .bindPopup(
            `<strong>${m.donorDetails?.name || 'Candidate'}</strong> (${
              m.donorBloodGroup
            })<br/>~${m.distanceKm} km (Tier ${m.tier ?? 'N/A'})<br/><em>Exact GPS hidden until accepted</em>`
          )
          .addTo(group);
      }
    });

    // Plot relayed partner hospitals if any
    (request.relayedHospitals || []).forEach((rh) => {
      // No exact coordinates returned on relay snapshot, tooltip note on hospital if needed
    });
  }, [request, eligibleMatches, tierRadiiKm, centerLat, centerLng]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
      <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radar className="w-4 h-4 text-rose-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Live Staged Radius Radar Map
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" /> Hospital
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-400 inline-block" /> Anonymized Zone (Notified)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Exact GPS (Accepted)
          </span>
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Lock className="w-3 h-3" /> Privacy-Preserving
          </span>
        </div>
      </div>
      <div ref={containerRef} className="w-full h-64 z-0" />
    </div>
  );
}
