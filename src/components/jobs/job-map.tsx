"use client";

import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";

/** One gig on the map. `area` is an approximate point, never an address. */
export interface MapGig {
  id: string;
  title: string;
  category: string;
  place: string | null;
  pay: string;
  urgent: boolean;
  area: { latitude: number; longitude: number };
}

interface JobMapProps {
  gigs: MapGig[];
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  onGigClick?: (gigId: string) => void;
}

// Milwaukee default center
const DEFAULT_CENTER: [number, number] = [-87.9065, 43.0389];
const DEFAULT_ZOOM = 11;
// Pins mark an area about a kilometre across, so zooming in further would
// suggest a precision the data doesn't have.
const MAX_ZOOM = 13;

function element(tag: string, text: string, style: string) {
  const node = document.createElement(tag);
  node.textContent = text; // textContent, never innerHTML: titles are user-written
  node.style.cssText = style;
  return node;
}

/** The popup for a pin, built from DOM nodes so user text can't inject markup. */
function popupContent(gig: MapGig) {
  const box = document.createElement("div");
  box.style.cssText = "background:#1c1c1c;color:#fafafa;padding:12px;border-radius:10px;font-family:Inter,system-ui,sans-serif;";
  box.append(
    element("div", gig.category, "font-size:12px;color:#a8a8a8;font-weight:500;"),
    element("div", gig.title, "font-size:14px;font-weight:600;margin-top:2px;"),
    element("div", gig.pay, "font-size:16px;font-weight:700;margin-top:6px;"),
    element("div", gig.place ? `Around ${gig.place}` : "Approximate area", "font-size:12px;color:#a8a8a8;margin-top:4px;"),
  );
  return box;
}

/**
 * Open gigs by general area. Each pin sits at the centre of a grid cell about
 * a kilometre wide, so it shows a neighbourhood, not where someone lives.
 */
export function JobMap({ gigs, center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM, onGigClick }: JobMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const [mapLoaded, setMapLoaded] = useState(false);
  // Set when the map can't start (a rejected token, no WebGL, blocked tiles).
  const [failed, setFailed] = useState(false);

  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

  useEffect(() => {
    if (!mapContainer.current || !token || map.current) return;

    mapboxgl.accessToken = token;
    try {
      map.current = new mapboxgl.Map({
        container: mapContainer.current,
        style: "mapbox://styles/mapbox/dark-v11",
        center,
        zoom,
        maxZoom: MAX_ZOOM,
      });
    } catch (error) {
      console.error("Gig map could not start", error instanceof Error ? error.name : "Unknown error");
      setFailed(true);
      return;
    }
    map.current.addControl(new mapboxgl.NavigationControl(), "top-right");
    let loaded = false;
    map.current.on("load", () => { loaded = true; setMapLoaded(true); });
    // An error before the first load means there is no map to show at all;
    // later ones (a missed tile) leave a usable map.
    map.current.on("error", () => {
      if (loaded) return;
      map.current?.remove();
      map.current = null;
      setFailed(true);
    });

    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, [token, center, zoom]);

  useEffect(() => {
    if (!map.current || !mapLoaded) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = gigs.map((gig) => {
      const pin = document.createElement("button");
      pin.type = "button";
      pin.setAttribute("aria-label", `${gig.title}, ${gig.pay}. Open gig.`);
      pin.textContent = gig.pay;
      pin.style.cssText = [
        "padding:4px 10px", "border-radius:999px", "cursor:pointer", "white-space:nowrap",
        "font:600 12px Inter,system-ui,sans-serif", "box-shadow:0 2px 8px rgba(0,0,0,0.5)",
        gig.urgent ? "background:#FF4D00;color:#0a0a0a;border:1px solid #FF4D00" : "background:#fafafa;color:#0a0a0a;border:1px solid #fafafa",
      ].join(";");
      pin.addEventListener("click", () => onGigClick?.(gig.id));

      const popup = new mapboxgl.Popup({ offset: 20, closeButton: false, maxWidth: "240px" })
        .setDOMContent(popupContent(gig));
      pin.addEventListener("mouseenter", () => popup.setLngLat([gig.area.longitude, gig.area.latitude]).addTo(map.current!));
      pin.addEventListener("mouseleave", () => popup.remove());

      return new mapboxgl.Marker(pin)
        .setLngLat([gig.area.longitude, gig.area.latitude])
        .addTo(map.current!);
    });

    if (gigs.length > 1) {
      const bounds = new mapboxgl.LngLatBounds();
      gigs.forEach((gig) => bounds.extend([gig.area.longitude, gig.area.latitude]));
      map.current.fitBounds(bounds, { padding: 60, maxZoom: 12 });
    } else if (gigs.length === 1) {
      map.current.setCenter([gigs[0].area.longitude, gigs[0].area.latitude]);
    }
  }, [gigs, mapLoaded, onGigClick]);

  if (!token || failed) {
    return (
      <div className="grid h-full w-full place-items-center rounded-card border border-line bg-card p-6 text-center">
        <p className="text-sm text-fg-muted">The map isn&apos;t available right now. The list below has every gig.</p>
      </div>
    );
  }

  return <div ref={mapContainer} className="h-full min-h-80 w-full overflow-hidden rounded-card border border-line" />;
}
