type Props={loading:boolean;status:number|null;identity:any;error:string;onSignIn:()=>void;onRetry:()=>void;onAccount:()=>void;onHome:()=>void};
export default function DashboardAccess({loading,status,identity,error,onSignIn,onRetry,onAccount,onHome}:Props){
 const denied=status===401||status===403;
 return <main className="section account-page"><span className="eyebrow">UNITYHOME WORKSPACE</span>
 <h1>{loading?'Loading your workspace…':denied?'An agency account is required.':'Workspace unavailable.'}</h1>
 {!loading&&<><p>{identity?.role==='buyer'?'You are signed in as a buyer. Your saved homes and inquiries are available in My account. The sales dashboard requires an agency owner or team account.':error||'Sign in with the account that owns or belongs to this agency.'}</p>
 {identity?.email&&<p>Signed in as <strong>{identity.email}</strong></p>}
 {denied?<><button className="btn" onClick={onSignIn}>Sign in with an agency account</button><button className="btn outline" onClick={onAccount}>View my inquiries</button></>:<button className="btn" onClick={onRetry}>Retry loading workspace</button>}
 </>}
 <button className="text-button" onClick={onHome}>Back to properties</button></main>;
}
