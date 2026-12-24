import { spawn } from 'node:child_process';
import path from 'node:path';
import { ErroHttp } from './comum.js';

/** Únicas ações que o celular pode pedir. */
export const ACOES = ['playpause', 'volup', 'voldown', 'mute', 'back', 'forward', 'fullscreen', 'closetab'];

/** Pedida só pela extensão, para o vídeo que abriu pausado. */
const INTERNAS = ['playaberto'];

const PRAZO = 8000; // o primeiro uso inclui a abertura do PowerShell

/**
 * Processo auxiliar: lê "número ação" por linha e responde "número resultado".
 * Termina sozinho quando a entrada fecha, ou seja, quando o servidor sai.
 * 0x01 = tecla estendida, 0x02 = soltar a tecla.
 */
export const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class Teclas {
  [StructLayout(LayoutKind.Sequential)] struct Mouse { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Teclado { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct Uniao { [FieldOffset(0)] public Mouse mouse; [FieldOffset(0)] public Teclado teclado; }
  [StructLayout(LayoutKind.Sequential)] struct Entrada { public uint tipo; public Uniao u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, Entrada[] entradas, int tamanho);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint codigo, uint tipo);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr janela, out uint processo);
  [StructLayout(LayoutKind.Sequential)] struct Area { public int esquerda, topo, direita, base_; }
  [StructLayout(LayoutKind.Sequential)] struct Monitor { public int tamanho; public Area tela, util; public uint flags; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr janela, out Area area);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr janela, uint modo);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref Monitor info);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr janela, int indice);
  public static int Tamanho() { return Marshal.SizeOf(typeof(Entrada)); }
  public static bool ChromeNaFrente() {
    uint id;
    GetWindowThreadProcessId(GetForegroundWindow(), out id);
    if (id == 0) return false;
    try { using (Process p = Process.GetProcessById((int)id)) return p.ProcessName.Equals("chrome", StringComparison.OrdinalIgnoreCase); }
    catch (ArgumentException) { return false; }
  }
  // Em tela cheia a janela perde a borda (WS_THICKFRAME) e ocupa o monitor inteiro.
  public static bool TelaCheia() {
    IntPtr janela = GetForegroundWindow();
    Area a;
    Monitor m = new Monitor();
    m.tamanho = Marshal.SizeOf(typeof(Monitor));
    if (!GetWindowRect(janela, out a) || !GetMonitorInfo(MonitorFromWindow(janela, 2), ref m)) return false;
    return (GetWindowLong(janela, -16) & 0x00040000) == 0 && a.esquerda <= m.tela.esquerda && a.topo <= m.tela.topo
      && a.direita >= m.tela.direita && a.base_ >= m.tela.base_;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr janela, System.Text.StringBuilder texto, int max);
  // O título só serve para esta conferência: não sai daqui.
  public static bool AbaDeStreaming() {
    var texto = new System.Text.StringBuilder(1024);
    GetWindowText(GetForegroundWindow(), texto, texto.Capacity);
    return TituloDeStreaming(texto.ToString());
  }
  public static bool TituloDeStreaming(string titulo) {
    titulo = System.Text.RegularExpressions.Regex.Replace(titulo, " [-\u2013\u2014] Google Chrome.*$", "").Trim();
    if (System.Text.RegularExpressions.Regex.IsMatch(titulo, "(Google|Gmail|Outlook|YouTube|Bing)$")) return false;
    return System.Text.RegularExpressions.Regex.IsMatch(titulo,
      "^(Netflix|HBO Max|Crunchyroll|Disney\\+|Prime Video)$|\\s[-\u2013\u2014|\u2022\u00b7:]\\s(Netflix|HBO Max|Crunchyroll|Disney\\+|Prime Video)$|^Prime Video: ");
  }
  // Com ctrl, segura Ctrl em volta da tecla.
  public static bool Apertar(ushort vk, bool estendida, bool ctrl) {
    if (ctrl) {
      Entrada[] c = new Entrada[4];
      ushort[] codigos = { 0x11, vk, vk, 0x11 };
      for (int i = 0; i < 4; i++) {
        c[i].tipo = 1;
        c[i].u.teclado.vk = codigos[i];
        c[i].u.teclado.scan = (ushort)MapVirtualKey(codigos[i], 0);
        c[i].u.teclado.flags = i > 1 ? 2u : 0u;
      }
      return SendInput(4, c, Tamanho()) == 4;
    }
    Entrada[] e = new Entrada[2];
    for (int i = 0; i < 2; i++) {
      e[i].tipo = 1;
      e[i].u.teclado.vk = vk;
      e[i].u.teclado.scan = (ushort)MapVirtualKey(vk, 0);
      e[i].u.teclado.flags = (estendida ? 1u : 0u) | (i == 1 ? 2u : 0u);
    }
    return SendInput(2, e, Tamanho()) == 2;
  }
}
'@
$simular = $env:CONTROLE_SIMULAR -eq '1'
$teclas = @{
  espaco = @(0x20, $false); midia = @(0xB3, $true); esc = @(0x1B, $false); f = @(0x46, $false); m = @(0x4D, $false); fechar = @(0x57, $false, $true)
  esquerda = @(0x25, $true); cima = @(0x26, $true); direita = @(0x27, $true); baixo = @(0x28, $true)
}
# Atalhos dos players da Netflix, Prime Video e HBO Max. Só valem com o Chrome na frente.
function Escolher-Tecla($acao) {
  if (-not [Teclas]::ChromeNaFrente()) {
    if ($acao -eq 'playpause') { return 'midia' } # chega ao Chrome mesmo atrás de outra janela
    return $null
  }
  switch ($acao) {
    'playpause' { 'espaco' } # a tecla de mídia só vale depois do primeiro play
    'volup' { 'cima' }
    'voldown' { 'baixo' }
    'mute' { 'm' }
    'back' { 'esquerda' }
    'forward' { 'direita' }
    # Nem todo player sai da tela cheia com F. Esc só vai em tela cheia: fora dela, fecha o vídeo no Prime.
    'playaberto' { if ([Teclas]::AbaDeStreaming()) { 'espaco' } else { 'titulo' } }
    'closetab' { if ([Teclas]::AbaDeStreaming()) { 'fechar' } else { 'titulo' } }
    'fullscreen' { if ([Teclas]::TelaCheia()) { 'esc' } else { 'f' } }
  }
}
$acoes = 'playpause', 'volup', 'voldown', 'mute', 'back', 'forward', 'fullscreen', 'closetab', 'playaberto'
while ($null -ne ($linha = [Console]::In.ReadLine())) {
  $numero, $acao = $linha.Trim() -split ' ', 2
  $resultado = 'erro'
  try {
    if ($acoes -ccontains $acao) {
      $tecla = Escolher-Tecla $acao
      if (-not $tecla) { $resultado = 'foco' }
      elseif ($tecla -eq 'titulo') { $resultado = 'titulo' }
      elseif ($simular) { $resultado = "simulado-$([Teclas]::Tamanho())-$tecla" }
      elseif ([Teclas]::Apertar($teclas[$tecla][0], $teclas[$tecla][1], [bool]$teclas[$tecla][2])) { $resultado = 'ok' }
    }
  } catch { $resultado = 'erro' }
  [Console]::Out.WriteLine("$numero $resultado")
  [Console]::Out.Flush()
}
`;

function abrirAuxiliar({ simular = false } = {}) {
  const programa = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return spawn(programa, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, CONTROLE_SIMULAR: simular ? '1' : '' },
  });
}

/**
 * Controle por teclas, com um único processo auxiliar que é reaberto se cair.
 * simular = true faz tudo, menos apertar a tecla.
 */
export function criarControle({ simular = false, abrir = () => abrirAuxiliar({ simular }), prazo = PRAZO } = {}) {
  const pendentes = new Map();
  let auxiliar = null;
  let numero = 0;

  function derrubar(processo) {
    if (auxiliar !== processo) return;
    auxiliar = null;
    for (const { rejeitar } of pendentes.values()) rejeitar();
    pendentes.clear();
    processo.kill();
  }

  function iniciar() {
    if (auxiliar) return auxiliar;
    const processo = abrir();
    auxiliar = processo;
    let resto = '';
    processo.stdout.setEncoding('utf8');
    processo.stdout.on('data', (texto) => {
      const linhas = (resto + texto).split(/\r?\n/);
      resto = linhas.pop();
      for (const linha of linhas) {
        const [n, resultado] = linha.split(' ');
        pendentes.get(Number(n))?.resolver(resultado);
      }
    });
    processo.stdin.on('error', () => derrubar(processo));
    processo.on('error', () => derrubar(processo));
    processo.on('exit', () => derrubar(processo));
    return processo;
  }

  async function executar(acao) {
    if (!ACOES.includes(acao) && !INTERNAS.includes(acao)) throw new ErroHttp(400, 'Comando desconhecido.');
    const processo = iniciar();
    const n = ++numero;
    let relogio;
    const resultado = await new Promise((resolver, rejeitar) => {
      pendentes.set(n, { resolver, rejeitar });
      // Sem resposta, derruba o auxiliar: a tecla não pode sair atrasada depois do erro.
      relogio = setTimeout(() => derrubar(processo), prazo);
      processo.stdin.write(`${n} ${acao}\n`);
    }).catch(() => 'erro').finally(() => {
      clearTimeout(relogio);
      pendentes.delete(n);
    });
    if (resultado === 'foco') throw new ErroHttp(409, 'O Chrome não está na frente no notebook. Clique na janela do vídeo e tente de novo.');
    if (resultado === 'titulo') throw new ErroHttp(409, 'Não consegui confirmar que a aba da frente no notebook é de um streaming, então não fechei nada.');
    if (resultado !== 'ok' && !(simular && resultado.startsWith('simulado'))) {
      throw new ErroHttp(500, 'O notebook não conseguiu apertar a tecla. Tente de novo.');
    }
    return resultado;
  }

  return {
    iniciar,
    executar,
    encerrar() { if (auxiliar) derrubar(auxiliar); },
  };
}
