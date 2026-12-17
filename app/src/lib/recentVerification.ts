type RecentVerification = {deadline:number;session:string|null};
let verification:RecentVerification={deadline:0,session:null};

export function setRecentVerification(deadline=0) {
  verification={deadline,session:deadline?sessionStorage.getItem('shenerio-session'):null};
}
export function verificationTimeRemaining() {
  return verification.session===sessionStorage.getItem('shenerio-session')?verification.deadline-Date.now():0;
}
export function hasRecentVerification() {
  return verificationTimeRemaining()>0;
}
