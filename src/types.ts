export type Lang = 'zh' | 'ar';

export type Role = 'customer' | 'staff' | 'dispatcher';

export type AccountRole = 'staff' | 'dispatcher';

export interface Account {
  username: string;
  password: string;
  role: AccountRole;
  displayName: string;
  displayNameAr: string;
}

export interface Session {
  username: string;
  role: AccountRole;
  displayName: string;
}

export type VehicleFieldKey = 'vehicle' | 'cabinet' | 'deposit' | 'fee';

export interface Vehicle {
  id: string;
  /** 车牌 / 车辆编号 */
  plate: string;
  plateAr: string;
  /** 车型名称（中文） */
  name: string;
  nameAr: string;
  /** 柜号（钥匙柜 / 储物柜编号） */
  cabinetNo: string;
  /** 押金，单位 CNY */
  deposit: number;
  /** 使用费（本单报价），单位 CNY */
  usageFee: number;
  /** 费率说明 */
  rateText: string;
  rateTextAr: string;
}

export interface CheckEvent {
  vehicleId: string;
  field: VehicleFieldKey;
  /** 交错核对的全局顺序，从 1 开始 */
  order: number;
  /** 相对导航起点的毫秒时间戳 */
  atMs: number;
}

export type EntryMode = 'fallback' | 'detail';

export type ReceiptStatus = 'confirmed' | 'handed_over' | 'released' | 'rejected';

export interface ConditionItem {
  key: string;
  state: 'ok' | 'issue' | 'na';
  note?: string;
}

export interface VehicleHandover {
  vehicleId: string;
  keyHanded: boolean;
  keyTag: string;
  condition: ConditionItem[];
  damageNote: string;
}

export interface HandoverRecord {
  staffUsername: string;
  staffName: string;
  atMs: number;
  atIso: string;
  keyCount: number;
  vehicles: VehicleHandover[];
}

export interface ReleaseRecord {
  dispatcherUsername: string;
  dispatcherName: string;
  atMs: number;
  atIso: string;
  decision: 'released' | 'rejected';
  gate: string;
  note: string;
}

export interface ResourceRow {
  url: string;
  file: string;
  kind: 'document' | 'script' | 'stylesheet' | 'font' | 'image' | 'other';
  initiatorType: string;
  startTime: number;
  duration: number;
  transferSize: number;
  encodedBodySize: number;
  decodedBodySize: number;
}

export interface RectSnapshot {
  tMs: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShiftDelta {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  maxAbs: number;
}

export interface EntryProfile {
  mode: EntryMode;
  labelKey: string;
  actionableAtMs: number | null;
  confirmClickedAtMs: number | null;
  resources: ResourceRow[];
  totalTransferBytes: number;
  fontBytes: number;
  ctaBaseline: RectSnapshot | null;
  ctaBeforeFont: RectSnapshot | null;
  ctaAfterFont: RectSnapshot | null;
  shift: ShiftDelta | null;
}

export interface FontAuditReport {
  lang: Lang;
  marks: Record<string, number>;
  resources: ResourceRow[];
  ctaHistory: RectSnapshot[];
  fallbackFont: { status: string; requestedAtMs: number | null; readyAtMs: number | null; files: string[] };
  detailFont: { status: 'idle' | 'waiting' | 'loading' | 'ready' | 'timeout' | 'skipped-zh'; requestedAtMs: number | null; loadedAtMs: number | null; delayMs: number; files: string[] };
  entries: Record<EntryMode, EntryProfile>;
  landmarkRects: { id: string; before: RectSnapshot | null; after: RectSnapshot | null }[];
  printCalls: number;
  generatedAtMs: number;
}

export interface Receipt {
  id: string;
  createdAtIso: string;
  createdAtMs: number;
  lang: Lang;
  customerName: string;
  customerPhone: string;
  stationName: string;
  stationNameAr: string;
  vehicles: Vehicle[];
  checks: CheckEvent[];
  entryMode: EntryMode;
  totals: { deposit: number; usage: number; grand: number };
  status: ReceiptStatus;
  handover?: HandoverRecord;
  release?: ReleaseRecord;
  seed?: boolean;
  /** 确认时刻的审计快照；完整实时审计见 window.__STATION_AUDIT__ */
  auditSnapshot?: FontAuditReport;
}
