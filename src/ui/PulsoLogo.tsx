import './pulso-logo.css';

export function PulsoLogo({className=''}:{className?:string}){
 return <span className={`pulso-logo ${className}`}>
  <img className="pulso-logo__light" src="/brand/pulso-logo-claro.svg" alt="Pulso Music" width="96" height="96"/>
  <img className="pulso-logo__dark" src="/brand/pulso-logo-oscuro.svg" alt="Pulso Music" width="96" height="96"/>
 </span>;
}
