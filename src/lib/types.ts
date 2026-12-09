export type UserRole =
  | 'measurement'
  | 'estimator'
  | 'preparation'
  | 'installer'
  | 'admin';

export type JobStage = 'measured' | 'quoted' | 'approved' | 'installed';

export type WindowType = 'curtain' | 'blind';

export interface Profile {
  id: string;
  name: string;
  role: UserRole;
}

export interface Job {
  id: string;
  code: string;
  stage: JobStage;
  client_name: string;
  phone: string | null;
  address: string | null;
  install_at: string | null;
  measured_by: string | null;
  notes: string | null;
  sewing_machine: boolean;
  extras: string[];
  quote_ref: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface JobWindow {
  id: string;
  job_id: string;
  position: number;
  location: string;
  type: WindowType;
  width_text: string;
  length_text: string;
  curtain_yards: number | null;
  voile_yards: number | null;
  fabric_code: string | null;
  remarks: string | null;
}

export type JobWindowInput = Omit<JobWindow, 'id' | 'job_id'> & {
  id?: string;
  job_id?: string;
};

export interface ChecklistTick {
  job_id: string;
  item_key: string;
  ticked: boolean;
  ticked_by: string | null;
  ticked_at: string;
}

export interface StageLogEntry {
  id: string;
  job_id: string;
  from_stage: JobStage | null;
  to_stage: JobStage;
  user_id: string;
  at: string;
}

export interface JobFile {
  id: string;
  job_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  uploaded_by: string;
  created_at: string;
}

export interface JobWithRelations extends Job {
  windows: JobWindow[];
  checklist_ticks: ChecklistTick[];
}

export const STAGE_LABELS: Record<JobStage, string> = {
  measured: 'To quote',
  quoted: 'Quoted',
  approved: 'Ready to install',
  installed: 'Installed',
};
