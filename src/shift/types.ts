/** 同车轮班交接模块的前端类型，与 server/shift-domain.mjs 的状态形状对应。 */

export type ShiftRole = 'driver' | 'desk';

export interface DriverAuth {
  kind: 'driver';
  id: string;
  username: string;
  name: string;
  badge: string;
}

export interface DeskAuth {
  kind: 'desk';
  id: string;
  username: string;
  name: string;
  badge: string;
  title: string;
}

export type ShiftAuth = DriverAuth | DeskAuth;

export interface ShiftSession {
  token: string;
  auth: ShiftAuth;
}

export interface ShiftVehicle {
  id: string;
  plate: string;
  plateAr: string;
  name: string;
  nameAr: string;
  cabinetNo: string;
  keyTag: string;
  stationZh: string;
  stationAr: string;
}

export interface DriverRecord {
  id: string;
  username?: string;
  name: string;
  nameAr?: string;
  badge: string;
  phone?: string;
  phoneMask: string;
  team: string;
  license?: string;
}

export type InstructionState = 'active' | 'withdrawn' | 'pending_redelivery';

export interface ActualReturn {
  atMs: number;
  atIso: string;
  late: boolean;
  lateMinutes: number;
  keyReturned: boolean;
  conditionConfirmed: boolean;
  note: string;
  confirmedById: string;
  confirmerName: string;
  confirmerRole: ShiftRole;
}

export interface RedeliveryState {
  status: 'waiting' | 'delivered';
  requestedAtMs: number | null;
  requestedByName?: string | null;
  deliveredAtMs?: number;
  deliveredBy?: string;
  versionId?: string;
}

export interface ShiftSlot {
  id: string;
  index: number;
  code: string;
  titleZh: string;
  titleAr: string;
  planNote: string;
  vehicleId: string;
  driverId: string;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
  activeVersionId: string;
  instructionState: InstructionState;
  actualReturn: ActualReturn | null;
  printedSlipIds: string[];
  redelivery: RedeliveryState | null;
  correctionVersionId?: string;
  withdrawnAtMs?: number;
}

export type ContentKind = 'external-import' | 'correction' | 'redelivery';

export interface ContentVersion {
  id: string;
  kind: ContentKind;
  status: 'approved' | 'withdrawn';
  title: string;
  /** 仅授权的 instruction 接口 / 台员完整状态会携带原文 */
  rawHtml?: string;
  note?: string;
  createdAtMs: number;
  approvedBy: string;
}

export interface PrintSlip {
  id: string;
  slotId: string;
  driverId: string;
  driverName: string;
  driverBadge: string;
  driverPhoneMask: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleCabinet: string;
  vehicleKeyTag: string;
  stationZh: string;
  stationAr: string;
  slotCode: string;
  slotTitleZh: string;
  slotTitleAr: string;
  slotStartIso: string;
  slotEndIso: string;
  slotStartMs: number;
  slotEndMs: number;
  versionId: string;
  versionTitle: string;
  cap?: string;
  snapshotHtml: string;
  text?: string;
  contentHash: string;
  issuedAtMs: number;
  issuedBy: string;
  printCount: number;
  firstPrintedAtMs: number | null;
}

export interface CopyDraft {
  id: string;
  cap?: string;
  slotId: string;
  driverId: string;
  versionId: string;
  html: string;
  text?: string;
  createdAtMs: number;
  createdBy: string;
}

export interface ShiftEvent {
  id: string;
  type: string;
  slotId?: string;
  atMs: number;
  byName?: string;
  detail?: string;
}

export interface ShiftState {
  dataVersion: number;
  seededAtMs: number;
  vehicle: ShiftVehicle;
  deskAccount: { id: string; username: string; name: string; role: string; badge: string; title: string } | null;
  drivers: DriverRecord[];
  slots: ShiftSlot[];
  versions: ContentVersion[];
  slips: PrintSlip[];
  copies: CopyDraft[];
  events: ShiftEvent[];
  seq: { version: number; slip: number; copy: number; event: number };
  templates: { correctionHtml: string } | null;
}

export interface InstructionResponse {
  slot: ShiftSlot;
  version: ContentVersion;
}

export class ShiftApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ShiftApiError';
    this.status = status;
    this.code = code;
  }
}
