$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "[1/4] Building dist/ locally on PC (0 RAM load on RPi4)..."
npm run lint
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/4] Updating git code on RPi4..."
ssh enzo@rpi4 "cd ~/ElectroStock && git pull origin main"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[3/4] Uploading pre-built dist/ to RPi4..."
tar -czf dist.tar.gz dist
scp dist.tar.gz enzo@rpi4:~/ElectroStock/dist.tar.gz
Remove-Item dist.tar.gz -Force
ssh enzo@rpi4 "cd ~/ElectroStock && rm -rf dist && tar -xzf dist.tar.gz && rm -f dist.tar.gz"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[4/4] Restarting ElectroStock via PM2..."
ssh enzo@rpi4 "export PATH=`$HOME/.nvm/versions/node/`$(ls `$HOME/.nvm/versions/node | tail -n 1)/bin:`$PATH; pm2 restart ElectroStock; sleep 2; pm2 list"
