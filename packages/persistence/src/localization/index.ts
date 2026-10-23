export interface LocalizationSource {
  id: string;
  organization_id: string;
  project_id: string;
  work_id: string;
  branch_id: string;
  node_id: string;
  revision_id: string;
  segment_id: string;
  locale: string;
  source_hash: string;
  text: string;
}
export interface LocalizationTarget {
  id: string;
  source_id: string;
  locale: string;
  version: number;
  text: string;
  state: 'machine' | 'review';
  issues: string[];
}
