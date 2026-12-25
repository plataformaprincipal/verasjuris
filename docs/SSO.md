# Login corporativo

OpenID Connect com código e PKCE (`apps/api/src/modules/corporate`). SAML não é suportado.

- Contratação: `ENT_SSO_SCIM`, por proposta. Libera `enterprise.sso`.
- A empresa prova o domínio de e-mail por TXT em `_verasjuris.DOMINIO`. Um domínio, uma organização.
- `state`, `nonce` e PKCE valem uma vez, por 10 minutos, presos ao navegador que começou.
- A assinatura do provedor é conferida com as chaves públicas dele: RS256 ou ES256.
- Só entra e-mail de domínio confirmado. Conta da equipe VerasJuris nunca entra por aqui.
- "Exigir" só liga depois de uma entrada que deu certo. O dono sempre mantém a senha.
- Retorno a cadastrar no provedor: `https://www.verasjuris.com/entrar/sso` e, com marca própria, o mesmo
  caminho no endereço do cliente.
