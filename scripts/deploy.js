const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [admin, etudiant1, etudiant2] = await hre.ethers.getSigners();

  console.log("--------------------------------------------------");
  console.log(" Déploiement du Vote Étudiant avec Approbation & Rejet Admin");
  console.log(` Admin (Université) : ${admin.address}`);
  console.log("--------------------------------------------------");

  const StudentVoting = await hre.ethers.getContractFactory("StudentVoting");
  const voting = await StudentVoting.deploy();
  await voting.waitForDeployment();

  const contractAddress = await voting.getAddress();
  console.log(`✅ Contrat déployé à l'adresse : ${contractAddress}`);

  // 1. Ajouter 3 listes candidates
  await (await voting.connect(admin).addCandidate("Sarah (Liste Tech & Innovation)")).wait();
  await (await voting.connect(admin).addCandidate("Lucas (Liste Campus Écologique)")).wait();
  await (await voting.connect(admin).addCandidate("Emma (Union Étudiante & Culture)")).wait();
  console.log("✅ 3 candidats ajoutés.");

  // 2. Étudiant 2 demande son inscription (en attente d'approbation dans le panneau admin)
  await (await voting.connect(etudiant2).requestRegistration()).wait();
  console.log(`⏳ Étudiant 2 (${etudiant2.address}) en attente d'approbation ou de rejet.`);

  // 3. Sauvegarder pour le Frontend
  const contractArtifact = await hre.artifacts.readArtifact("StudentVoting");
  const contractData = {
    address: contractAddress,
    abi: contractArtifact.abi,
    adminAddress: admin.address,
    etudiant1Address: etudiant1.address,
    etudiant2Address: etudiant2.address
  };

  const frontendDir = path.join(__dirname, "..", "frontend", "src");
  fs.writeFileSync(
    path.join(frontendDir, "contractData.json"),
    JSON.stringify(contractData, null, 2)
  );

  console.log("✅ Configuration enregistrée dans frontend/src/contractData.json");
  console.log("--------------------------------------------------");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
