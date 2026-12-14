/** How a pin looks (ADR-071): stopped wins, then not checked, else working. */
export type MapPinState = "working" | "stopped" | "unchecked";

export interface MapPin {
  /** Stable id the page gets back on click, usually the building id. */
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly state: MapPinState;
  /** Short text for the hover title, for example the address. */
  readonly label: string;
}

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

export interface MapStyleUrls {
  readonly light: string;
  readonly dark: string;
}

export interface OwnPosition extends LatLon {
  /** Phone accuracy radius in metres, when known. */
  readonly accuracyM?: number | undefined;
}

export interface MapViewProps {
  readonly pins: readonly MapPin[];
  /** Accessible name of the map region. */
  readonly label: string;
  readonly styles: MapStyleUrls;
  readonly selectedId?: string | null | undefined;
  readonly onSelect?: ((id: string) => void) | undefined;
  /**
   * When this value changes, the map zooms to fit the pins it then has, for
   * example after picking a locality (CRM revision 1, remark 5).
   */
  readonly fitKey?: string | null | undefined;
  /** The viewer's own position (field map), drawn as a dot. */
  readonly you?: OwnPosition | null | undefined;
  /** Moves the view to the phone each time a new position arrives ("Lifts near me"). */
  readonly followYou?: boolean | undefined;
  /** Pixel height; the map fills its parent's width. */
  readonly height?: number | undefined;
  readonly className?: string | undefined;
}

export interface LocationPickerProps {
  readonly value: LatLon | null;
  readonly onChange: (value: LatLon) => void;
  readonly label: string;
  readonly styles: MapStyleUrls;
  readonly height?: number | undefined;
  readonly className?: string | undefined;
}
