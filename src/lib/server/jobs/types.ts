export type SourceType='greenhouse'|'lever';
export interface SourceConfig {id:string;user_id:number;type:SourceType;name:string;board_id:string;enabled:number;}
export interface SourceJob {
  externalId:string;title:string;company:string;location:string|null;
  employmentType:'fulltime'|'parttime'|'contract'|null;
  workArrangement:'onsite'|'hybrid'|'remote'|null;
  description:string|null;sourceUrl:string;applyUrl:string|null;postedAt:number|null;
}
export interface JobPreferences {
  locationText:string;employmentTypes:string[];workArrangements:string[];
  includeRemote:boolean;includeTemporary:boolean;includeContract:boolean;minimumPayCents:number|null;
}
export interface MatchResult {
  score:number;breakdown:Record<string,number>;reasons:string[];concerns:string[];excluded:string|null;
}
