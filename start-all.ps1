# Script de démarrage tout-en-un pour la Plateforme de Vote Étudiant Blockchain (CampusVote)
$ProjectDir = $PSScriptRoot
if (-not $ProjectDir) { $ProjectDir = "C:\Users\youss\.gemini\antigravity\scratch\ethereum-ecommerce" }
Set-Location -Path $ProjectDir

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   CampusVote - Système de Vote Décentralisé Étudiant    " -ForegroundColor Green
Write-Host "         Blockchain Ethereum • Multi-Entités • MetaMask   " -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "Répertoire du projet : $ProjectDir" -ForegroundColor Gray

# 1. Démarrer le nœud Hardhat dans une nouvelle fenêtre PowerShell
Write-Host "[1/3] Lancement de la Blockchain Locale Hardhat (RPC: http://127.0.0.1:8545)..." -ForegroundColor Yellow
Start-Process powershell -WorkingDirectory $ProjectDir -ArgumentList "-NoExit", "-Command", "Set-Location '$ProjectDir'; npm run chain"

Start-Sleep -Seconds 4

# 2. Déployer le Smart Contract StudentVoting et initialiser les entités
Write-Host "[2/3] Déploiement du Smart Contract StudentVoting et initialisation des rôles..." -ForegroundColor Yellow
npm run deploy:local

# 3. Démarrer l'application Frontend React
Write-Host "[3/3] Lancement du Frontend React (http://localhost:5173)..." -ForegroundColor Yellow
Start-Process powershell -WorkingDirectory $ProjectDir -ArgumentList "-NoExit", "-Command", "Set-Location '$ProjectDir'; npm run frontend"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "🎉 Plateforme de vote prête ! Ouvrez votre navigateur sur http://localhost:5173" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan
