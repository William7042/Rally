export type MapTask = {
  id: string;
  title: string;
  lat: number;
  lng: number;
  status: string;
  place?: string;
  detail?: string;
  pulse?: boolean;
  drop?: boolean;
};

export type MapPerson = {
  userId: string;
  name: string;
  initials: string;
  lat: number;
  lng: number;
  accuracyM: number;
  lastSeen: string;
  taskTitle: string | null;
  stale: boolean;
};

export type MapFocus = { lat: number; lng: number; token: number } | null;
