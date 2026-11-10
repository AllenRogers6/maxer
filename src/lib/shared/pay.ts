const PAY_TERMS=/(?:\$\s?\d[\d,.]*(?:\s?[-–]\s?\$?\d[\d,.]*)?\s*(?:\/\s?(?:hr|hour|yr|year|week|month)|per\s+(?:hour|year|week|month)|(?:hourly|annually|annual|salary))|(?:salary|compensation|pay range|hourly rate|starting pay)[^\n$]{0,40}\$\s?\d[\d,.]*)/i;
export function hasPayDisclosure(value:string|null|undefined):boolean{return PAY_TERMS.test(value??'');}
