export interface OccupationalProjection {
  title:string;
  soc:string;
  employmentChangeThousands:number;
  growthPercent:number;
  medianAnnualWage:number;
  measure:'fastest-growth'|'largest-job-gains';
}

export const BLS_PROJECTION_RELEASE_DATE='2026-08-27';
export const BLS_PROJECTION_BASE_YEAR=2025;
export const BLS_PROJECTION_END_YEAR=2035;
export const BLS_FASTEST_GROWING_URL='https://www.bls.gov/emp/tables/fastest-growing-occupations.htm';
export const BLS_LARGEST_GAINS_URL='https://www.bls.gov/emp/tables/occupations-most-job-growth.htm';
export const BLS_METHOD_URL='https://www.bls.gov/emp/documentation/data-overview.htm';

export const OCCUPATIONAL_PROJECTIONS_2025_2035:OccupationalProjection[]=[
  {title:'Nurse practitioners',soc:'29-1171',employmentChangeThousands:137.8,growthPercent:41.0,medianAnnualWage:132300,measure:'fastest-growth'},
  {title:'Solar photovoltaic installers',soc:'47-2231',employmentChangeThousands:11.3,growthPercent:36.5,medianAnnualWage:53140,measure:'fastest-growth'},
  {title:'Data scientists',soc:'15-2051',employmentChangeThousands:95.4,growthPercent:34.6,medianAnnualWage:120230,measure:'fastest-growth'},
  {title:'Wind turbine service technicians',soc:'49-9081',employmentChangeThousands:3.5,growthPercent:29.5,medianAnnualWage:64120,measure:'fastest-growth'},
  {title:'Medical and health services managers',soc:'11-9111',employmentChangeThousands:155.1,growthPercent:24.2,medianAnnualWage:123860,measure:'fastest-growth'},
  {title:'Physical therapist assistants',soc:'31-2021',employmentChangeThousands:26.2,growthPercent:23.0,medianAnnualWage:68380,measure:'fastest-growth'},
  {title:'Psychiatric technicians',soc:'29-2053',employmentChangeThousands:36.0,growthPercent:22.3,medianAnnualWage:45130,measure:'fastest-growth'},
  {title:'Computer and information research scientists',soc:'15-1221',employmentChangeThousands:8.4,growthPercent:21.8,medianAnnualWage:140300,measure:'fastest-growth'},
  {title:'Occupational therapy assistants',soc:'31-2011',employmentChangeThousands:11.2,growthPercent:21.5,medianAnnualWage:72300,measure:'fastest-growth'},
  {title:'Ophthalmic medical technicians',soc:'29-2057',employmentChangeThousands:15.5,growthPercent:21.4,medianAnnualWage:45570,measure:'fastest-growth'},
  {title:'Physician assistants',soc:'29-1071',employmentChangeThousands:35.7,growthPercent:21.1,medianAnnualWage:135880,measure:'fastest-growth'},
  {title:'Information security analysts',soc:'15-1212',employmentChangeThousands:40.6,growthPercent:21.0,medianAnnualWage:129180,measure:'fastest-growth'},
  {title:'Occupational health and safety technicians',soc:'19-5012',employmentChangeThousands:6.1,growthPercent:19.4,medianAnnualWage:61560,measure:'fastest-growth'},
  {title:'Hearing aid specialists',soc:'29-2092',employmentChangeThousands:2.2,growthPercent:19.4,medianAnnualWage:65160,measure:'fastest-growth'},
  {title:'Epidemiologists',soc:'19-1041',employmentChangeThousands:2.4,growthPercent:18.7,medianAnnualWage:87220,measure:'fastest-growth'},
  {title:'Occupational health and safety specialists',soc:'19-5011',employmentChangeThousands:26.4,growthPercent:18.5,medianAnnualWage:90150,measure:'fastest-growth'},
  {title:'Substance abuse, behavioral disorder, and mental health counselors',soc:'21-1018',employmentChangeThousands:98.0,growthPercent:18.4,medianAnnualWage:59350,measure:'fastest-growth'},
  {title:'Home health and personal care aides',soc:'31-1120',employmentChangeThousands:847.3,growthPercent:18.1,medianAnnualWage:35800,measure:'fastest-growth'},
  {title:'Health specialties teachers, postsecondary',soc:'25-1071',employmentChangeThousands:49.9,growthPercent:17.9,medianAnnualWage:107310,measure:'fastest-growth'},
  {title:'Industrial machinery mechanics',soc:'49-9041',employmentChangeThousands:79.7,growthPercent:17.8,medianAnnualWage:64520,measure:'fastest-growth'},

  {title:'Home health and personal care aides',soc:'31-1120',employmentChangeThousands:847.3,growthPercent:18.1,medianAnnualWage:35800,measure:'largest-job-gains'},
  {title:'Stockers and order fillers',soc:'53-7065',employmentChangeThousands:250.7,growthPercent:8.9,medianAnnualWage:37330,measure:'largest-job-gains'},
  {title:'Fast food and counter workers',soc:'35-3023',employmentChangeThousands:223.3,growthPercent:5.8,medianAnnualWage:31200,measure:'largest-job-gains'},
  {title:'Registered nurses',soc:'29-1141',employmentChangeThousands:194.7,growthPercent:5.6,medianAnnualWage:97550,measure:'largest-job-gains'},
  {title:'General and operations managers',soc:'11-1021',employmentChangeThousands:181.3,growthPercent:5.0,medianAnnualWage:105770,measure:'largest-job-gains'},
  {title:'Software developers',soc:'15-1252',employmentChangeThousands:174.7,growthPercent:10.2,medianAnnualWage:135980,measure:'largest-job-gains'},
  {title:'Cooks, restaurant',soc:'35-2014',employmentChangeThousands:171.4,growthPercent:12.1,medianAnnualWage:37390,measure:'largest-job-gains'},
  {title:'Medical and health services managers',soc:'11-9111',employmentChangeThousands:155.1,growthPercent:24.2,medianAnnualWage:123860,measure:'largest-job-gains'},
  {title:'Nurse practitioners',soc:'29-1171',employmentChangeThousands:137.8,growthPercent:41.0,medianAnnualWage:132300,measure:'largest-job-gains'},
  {title:'Construction laborers',soc:'47-2061',employmentChangeThousands:109.3,growthPercent:7.3,medianAnnualWage:47120,measure:'largest-job-gains'},
  {title:'Management analysts',soc:'13-1111',employmentChangeThousands:109.2,growthPercent:10.1,medianAnnualWage:101860,measure:'largest-job-gains'},
  {title:'Computer and information systems managers',soc:'11-3021',employmentChangeThousands:108.1,growthPercent:15.8,medianAnnualWage:175140,measure:'largest-job-gains'},
  {title:'Medical assistants',soc:'31-9092',employmentChangeThousands:107.6,growthPercent:12.9,medianAnnualWage:45690,measure:'largest-job-gains'},
  {title:'Substance abuse, behavioral disorder, and mental health counselors',soc:'21-1018',employmentChangeThousands:98.0,growthPercent:18.4,medianAnnualWage:59350,measure:'largest-job-gains'},
  {title:'Data scientists',soc:'15-2051',employmentChangeThousands:95.4,growthPercent:34.6,medianAnnualWage:120230,measure:'largest-job-gains'},
  {title:'Financial managers',soc:'11-3031',employmentChangeThousands:84.9,growthPercent:9.7,medianAnnualWage:166570,measure:'largest-job-gains'},
  {title:'Heavy and tractor-trailer truck drivers',soc:'53-3032',employmentChangeThousands:83.8,growthPercent:3.8,medianAnnualWage:58640,measure:'largest-job-gains'},
  {title:'Industrial machinery mechanics',soc:'49-9041',employmentChangeThousands:79.7,growthPercent:17.8,medianAnnualWage:64520,measure:'largest-job-gains'},
  {title:'Accountants and auditors',soc:'13-2011',employmentChangeThousands:79.4,growthPercent:5.0,medianAnnualWage:83680,measure:'largest-job-gains'},
  {title:'Electricians',soc:'47-2111',employmentChangeThousands:75.9,growthPercent:9.2,medianAnnualWage:63190,measure:'largest-job-gains'}
];

export function getFastestGrowingOccupations(limit=10):OccupationalProjection[]{
  return OCCUPATIONAL_PROJECTIONS_2025_2035.filter(item=>item.measure==='fastest-growth').sort((a,b)=>b.growthPercent-a.growthPercent).slice(0,limit);
}
export function getLargestProjectedGains(limit=10):OccupationalProjection[]{
  return OCCUPATIONAL_PROJECTIONS_2025_2035.filter(item=>item.measure==='largest-job-gains').sort((a,b)=>b.employmentChangeThousands-a.employmentChangeThousands).slice(0,limit);
}
