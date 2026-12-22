# Rota

Aplicativo local para Windows 64 bits que acompanha pacotes por links HTTPS de lojas e transportadoras, importa compras do Mercado Livre, Amazon Brasil e Shopee e envia avisos do Windows. A interface, o histórico e a confirmação de recebimento são locais. O programa não consulta o Gmail.

## Instalação

Baixe o ZIP da [versão mais recente](https://github.com/cleyziz1/rota-entregas/releases/latest), extraia a pasta inteira e abra `Entregas.exe`. São necessários o .NET Desktop Runtime 8 x64 e o Microsoft Edge WebView2 Runtime. O executável não tem assinatura digital. O perfil fica separado dos arquivos do programa.

A partir da versão 1.5.0, o Rota se atualiza na própria pasta. Ele consulta as versões publicadas no GitHub ao abrir e a cada seis horas, confere o SHA-256 informado pelo GitHub e instala quando a janela está oculta na bandeja. Com a janela aberta, use **Atualizar para…** no topo. Abrir uma versão mais nova encerra a antiga que ainda estiver na bandeja.

## Uso

- Para a **Oficial Farma**, cole `https://www.oficialfarma.com.br/` em **Adicionar**. O Rota abre **Meus pedidos**. Entre, abra um pedido e clique em **Usar esta página**. Quando a página mostra um link direto da Loggi, o Rota passa a consultar os dois sites no mesmo pacote.
- Para **outras lojas e transportadoras**, use **Conexões → Outros sites → Adicionar site**. Cole a página inicial para procurar uma entrega ou o link direto para monitorar um pacote. Use somente sites conhecidos. Confira o domínio antes de entrar. Links podem conter identificadores privados e ficam salvos no perfil local.
- Se o site pedir login ou a leitura falhar, clique em **Abrir site** no pacote. **Usar esta página** troca o endereço acompanhado pelo atual. **Voltar e sincronizar** mantém o endereço original. Se a loja mostrar um único link de rastreio externo reconhecido, o Rota o vincula ao pacote. Registros existentes com esse mesmo link são agrupados na próxima leitura da loja. Nomes iguais não bastam para unir pacotes.
- Nos detalhes do pacote, **Loja** e **Transportadora** mostram os dois status, com botões para abrir os sites. O resumo prioriza a transportadora após a primeira leitura válida e conserva a previsão disponível. O histórico identifica a origem de cada evento. Para parar de acompanhar um site, clique no **X** ao lado dele e confirme. O registro vai para **Arquivo**, onde pode ser restaurado. Arquivar o pacote inteiro pausa os dois sites.
- A leitura genérica considera o texto visível, a etapa atual e eventos com datas. Funciona melhor em páginas de um único pacote que reabrem com o mesmo endereço. Páginas que exigem redigitar um código, CAPTCHA, rastreio em imagens ou em quadros externos podem exigir consulta manual. O Rota não preenche formulários de rastreio.
- Em **Conexões**, escolha a loja e entre na conta pela janela oficial. Se um login abrir uma segunda janela, conclua a autenticação nela. Use **Meus pedidos** caso o retorno do login fique vazio. Em seguida, selecione **Voltar e sincronizar**.
- Quando uma entrega acompanhada for marcada como entregue, responda **Sim, recebi** para movê-la para **Finalizadas**. Com **Ainda não**, o pacote fica em Entregas sem aparecer em rota. Use **Confirmar recebimento** mais tarde. Se a loja demorar para atualizar, escolha **Já recebi este pacote**. Nenhum desses botões confirma recebimento na loja ou libera pagamento. Compras antigas descobertas já concluídas entram diretamente no histórico.
- O painel importa os pacotes que reconhece na página de compras. Para uma entrega ausente, abra os detalhes no site, copie a URL HTTPS de rastreio e cole em **Adicionar**. Códigos avulsos de transportadoras não funcionam como links.
- O lápis altera o nome local do pacote. Arquivar interrompe as consultas individuais sem cancelar compras. Em **Arquivo** é possível restaurar um pacote.
- O Rota avisa **uma vez por etapa** de cada pacote: em preparação, enviado, chega hoje, saiu para entrega, perto de você, pronto para retirada e entregue. Atraso, tentativa sem sucesso e cancelamento também avisam uma vez. Loja e transportadora do mesmo pacote contam como um só. Uma nova saída para entrega só avisa de novo em outro dia, depois de uma tentativa sem sucesso. Mudanças de previsão aparecem no histórico, sem aviso. A primeira leitura de uma compra já existente é silenciosa, a menos que ela esteja em rota ou pronta para retirada. Em **Preferências → Etapas que avisam**, desligue as que não quiser. Clicar no aviso abre o pacote.
- Quando o rastreio cita uma cidade ou um estado, o mapa mostra um caminhão no **último local registrado**, os locais anteriores e o próximo destino, se informado. O ponto fica no centro da cidade ou do estado, não na posição real do veículo. O caminhão muda de lugar quando a loja registra um novo local. O Rota relê esses pacotes a cada 60 segundos, mais o tempo de carregamento.
- Em **Preferências**, ajuste o raio para 500 m, 1 km ou 2 km. O limite inicial é de 1 km. Há também avisos por até três paradas, até 15 minutos ou indicação de chegada iminente, quando reconhecidos no texto da loja. A Shopee usa apenas status.
- Fechar ou ocultar a janela mantém o processo na bandeja. Para parar, use **Sair**. Reabra o app após reiniciar o Windows. Os avisos precisam do computador acordado, de internet e de notificações permitidas pelo Windows.

## Dados e precisão

Os conectores usam WebView2 para ler as páginas das lojas com a sessão local. O Rota não pede senhas no painel e não precisa de conta de desenvolvedor. A sessão anterior é reutilizada se ainda estiver válida. Mudanças nas páginas, verificação de identidade ou um login expirado podem interromper a importação. A autenticação depende da loja.

O Rota consulta as listas em intervalos de aproximadamente 90 segundos e os detalhes dos pacotes ativos em intervalos de 30 a 120 segundos, mais o tempo de carregamento. Reavalia a página aberta na janela da loja e até três mapas carregados a cada três segundos. Isso não acelera a atualização do GPS da loja. Os horários no histórico indicam a detecção de mudanças pelo programa.

O app verifica as compras reconhecidas nas páginas carregadas. Para importar outra página do histórico, abra-a em **Conexões** e aguarde a leitura. Se a loja mudar o link de uma compra, o app tenta recuperá-lo pelo identificador do pacote. Um mapa sem atualização deixa de aparecer após dois minutos. A proximidade expira em três minutos e o status de saída para entrega em quinze minutos sem leitura válida.

O mapa interativo usa Leaflet e imagens do OpenStreetMap. Quando o mapa do pedido informa o centro, o zoom e dois marcadores identificáveis, o Rota estima posições pela projeção de Mercator. A linha tracejada mede a separação entre os marcadores. Ela não representa uma rota por ruas, nem um prazo. O ponto do pacote pode estar arredondado ou atrasado. Quando não consegue calcular posições, o app tenta exibir a área do mapa da loja ou informa que só há status.

O perfil de login fica em `%LOCALAPPDATA%\RadarEntregas\Perfil`. O painel usa armazenamento local separado em `%LOCALAPPDATA%\RadarEntregas\Painel` para nomes, links, status, eventos e preferências. As cidades por onde o pacote passou também ficam salvas ali, e são reconhecidas por uma lista de municípios incluída no app, sem consulta externa. O histórico não inclui as coordenadas do entregador. As imagens do mapa interativo são solicitadas ao OpenStreetMap para a área exibida. O motor WebView2 pode manter seu próprio cache de navegação.

## Desenvolvimento

Requer .NET SDK 8, Node.js 22 ou superior e o WebView2 Runtime. Execute `npm ci`, `npm test` e `npm run build`. A publicação fica em `release` e requer o .NET Desktop Runtime 8 x64. Copie a pasta publicada inteira para atualizar a instalação com o aplicativo encerrado.

- `Entregas/Program.cs` e `Entregas/Fontes.cs` cuidam da janela nativa, das conexões, dos avisos e do temporizador.
- `Entregas/monitor.js` interpreta status, links e mapas reconhecidos nas páginas de pedidos.
- `ui/model.mjs` organiza o agendamento, a identificação dos pacotes e as mudanças de status.
- `Entregas/Atualizacao.cs` baixa, confere e troca os arquivos do app.
- `ui/lugares.mjs` identifica cidades e estados no rastreio com `ui/municipios.json` (dados de [municipios-brasileiros](https://github.com/kelvins/municipios-brasileiros), licença MIT).
- `ui/main.js` e `ui/style.css` implementam o painel e o mapa.
- `testes.cjs` e `tests/` exercitam regras e controles com dados sintéticos.
