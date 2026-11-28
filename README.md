# TEDFLIX

Interface web do TEDFLIX para Smart TV e navegador, organizada como um site estático.

## Estrutura

- `index.html`: entrada da aplicação.
- `css/`: estilos para TV e navegador.
- `js/`: aplicação principal, integrações de API e utilitários de foco/player.
- `assets/logo/`: logotipos e ícone do TEDFLIX.
- `assets/video/`: vídeo de transição da aplicação.
- `assets/icons/`, `assets/avatars/` e `js/pages/`: diretórios reservados para futuras extensões.

## Executar localmente

Como a aplicação usa módulos JavaScript, sirva os arquivos por HTTP em vez de abrir `index.html` diretamente:

```bash
python3 -m http.server 8080
```

Depois, abra <http://localhost:8080> no navegador.

## Integrações

A aplicação consome os serviços configurados em `js/config.js`, incluindo autenticação, catálogo e Pluto TV. O acesso a esses serviços depende da disponibilidade das APIs e das políticas de CORS correspondentes.

## Observações

Este repositório contém somente o frontend estático. Tokens de sessão são mantidos no navegador durante o uso e não são incluídos no código-fonte.
