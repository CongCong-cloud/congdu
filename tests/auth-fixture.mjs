import crypto from 'node:crypto';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';

/** Test-only OIDC service with real signed JWTs. Never contacts a real account. */
export async function authFixture(){
  const {privateKey,publicKey}=await generateKeyPair('RS256');const jwk=await exportJWK(publicKey);jwk.kid='congdu-test-key';jwk.alg='RS256';
  const codes=new Map(),refreshTokens=new Map();const calls=[];let registrations=0,rotations=0;
  const options={badNonce:false,badSubject:false,scope:'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',identityOnly:false};
  function authorize(input){
    const url=new URL(input),q=url.searchParams;
    const clientId=q.get('client_id')==='dynamic_agent_client'?`oaiapp_fixture_${++registrations}`:q.get('client_id');
    const code=crypto.randomUUID(),redirectUri=q.get('redirect_uri');
    codes.set(code,{clientId,redirectUri,nonce:q.get('nonce'),challenge:q.get('code_challenge')});
    const callback=new URL(redirectUri);callback.search=new URLSearchParams({code,client_id:clientId,state:q.get('state')}).toString();
    return {callback:callback.href,clientId,authorization:url};
  }
  async function tokens(record,refresh=false){
    const subject=options.badSubject?'different-subject':'subject-'+record.clientId;
    const token=await new SignJWT({email:'test@example.invalid',nonce:options.badNonce?'wrong-nonce':record.nonce??'refresh'}).setProtectedHeader({alg:'RS256',kid:jwk.kid}).setIssuer('https://auth.openai.com').setSubject(subject).setAudience(record.clientId).setIssuedAt().setExpirationTime('1h').sign(privateKey);
    const refreshToken='fixture-refresh-'+crypto.randomUUID();refreshTokens.set(refreshToken,record);
    return {id_token:token,...(options.identityOnly?{}:{access_token:'fixture-access-'+(++rotations),refresh_token:refreshToken}),token_type:'Bearer',expires_in:3600,scope:options.scope};
  }
  async function fetcher(input,request={}){
    const url=new URL(input);calls.push({url:url.href,method:request.method??'GET',body:request.body});
    if(url.pathname==='/.well-known/openid-configuration')return Response.json({issuer:'https://auth.openai.com',jwks_uri:'https://auth.openai.com/.well-known/jwks.json',revocation_endpoint:'https://auth.openai.com/api/accounts/oauth/revoke'});
    if(url.pathname==='/.well-known/jwks.json')return Response.json({keys:[jwk]});
    if(url.pathname==='/api/accounts/oauth/revoke')return new Response(null,{status:200});
    if(url.pathname==='/api/accounts/oauth/token'){
      const form=new URLSearchParams(request.body);
      if(form.get('grant_type')==='authorization_code'){
        const record=codes.get(form.get('code'));codes.delete(form.get('code'));
        const hash=crypto.createHash('sha256').update(form.get('code_verifier')??'').digest('base64url');
        if(!record||hash!==record.challenge||record.clientId!==form.get('client_id')||record.redirectUri!==form.get('redirect_uri'))return Response.json({error:'invalid_grant'},{status:400});
        return Response.json(await tokens(record));
      }
      const token=form.get('refresh_token'),record=refreshTokens.get(token);refreshTokens.delete(token);
      if(!record||record.clientId!==form.get('client_id'))return Response.json({error:'invalid_grant'},{status:400});
      return Response.json(await tokens(record,true));
    }
    throw new Error('Unexpected test endpoint '+url.pathname);
  }
  return {authorize,fetcher,calls,options};
}
