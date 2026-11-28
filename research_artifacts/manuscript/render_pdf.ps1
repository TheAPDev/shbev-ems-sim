# Step 1: open the python-docx draft read-only, convert §EQ§ marker paragraphs into native Word
#         equations (OMML; UnicodeMath '#(n)' numbering) and save ICISAS2026_manuscript_DRAFT_with_equations.docx.
# Step 2: in a fresh Word session, save that file as PDF (wdFormatPDF = 17; fonts are embedded).
# (ExportAsFixedFormat in the same session as the equation conversion was observed to hang; this two-step path does not.)
# Requires Microsoft Word on Windows.  Usage: powershell -ExecutionPolicy Bypass -File render_pdf.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
[string]$src = Join-Path $here 'ICISAS2026_manuscript_DRAFT.docx'
[string]$eqd = Join-Path $here 'ICISAS2026_manuscript_DRAFT_with_equations.docx'
[string]$pdf = Join-Path $here 'ICISAS2026_manuscript_DRAFT.pdf'

function Invoke-Word([scriptblock]$body, [object[]]$argsList, [int]$timeout = 180) {
  $job = Start-Job -ScriptBlock $body -ArgumentList $argsList
  if (Wait-Job $job -Timeout $timeout) { Receive-Job $job } else {
    Stop-Job $job; Get-Process WINWORD -ErrorAction SilentlyContinue | Stop-Process -Force
    throw "Word step timed out after $timeout s"
  }
}

Invoke-Word {
  param($src, $eqd)
  $w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
  try {
    $d = $w.Documents.Open($src, $false, $true)
    $marker = [string][char]0x00A7 + 'EQ' + [char]0x00A7; $n = 0
    for ($g = 0; $g -lt 50; $g++) {
      $r = $d.Content; $f = $r.Find; $f.ClearFormatting()
      if (-not $f.Execute($marker)) { break }
      $para = $r.Paragraphs.Item(1).Range
      $eq = $d.Range($para.Start, $para.End - 1)
      $t = $eq.Text.Substring($marker.Length); $eq.Text = $t
      $eq = $d.Range($para.Start, $para.Start + $t.Length)
      $eq.Font.Name = 'Cambria Math'; $eq.Font.Size = 10
      $m = $d.OMaths.Add($eq); $m.OMaths.Item(1).BuildUp(); $n++
    }
    $fmt = 16; $d.SaveAs2([ref]$eqd, [ref]$fmt); $d.Close([ref]0)
    "equations converted: $n"
  } finally { $w.Quit() | Out-Null }
} @($src, $eqd)

Invoke-Word {
  param($eqd, $pdf)
  $w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
  try {
    $d = $w.Documents.Open($eqd, $false, $true)
    $d.Repaginate(); $pages = $d.ComputeStatistics(2)
    $fmt = 17; $d.SaveAs2([ref]$pdf, [ref]$fmt); $d.Close([ref]0)
    "pdf pages: $pages"
  } finally { $w.Quit() | Out-Null }
} @($eqd, $pdf)
