const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Système de Vote Étudiant Blockchain - Approbation et Rejet Admin", function () {
  let voting;
  let admin, etudiant1, etudiant2;

  beforeEach(async function () {
    [admin, etudiant1, etudiant2] = await ethers.getSigners();

    const StudentVotingFactory = await ethers.getContractFactory("StudentVoting");
    voting = await StudentVotingFactory.deploy();
    await voting.waitForDeployment();

    // 2 candidats
    await voting.connect(admin).addCandidate("Sarah (Liste Tech)");
    await voting.connect(admin).addCandidate("Lucas (Liste Campus)");
  });

  it("1. L'admin peut APPROUVER une demande d'inscription", async function () {
    await voting.connect(etudiant1).requestRegistration();
    await voting.connect(admin).approveStudent(etudiant1.address);

    expect(await voting.isAuthorized(etudiant1.address)).to.be.true;
    expect(await voting.isPending(etudiant1.address)).to.be.false;

    // L'étudiant peut alors voter
    await voting.connect(etudiant1).vote(1);
    const c1 = await voting.candidates(1);
    expect(c1.voteCount).to.equal(1n);
  });

  it("2. L'admin peut REFUSER une demande d'inscription", async function () {
    await voting.connect(etudiant2).requestRegistration();
    await voting.connect(admin).rejectStudent(etudiant2.address);

    expect(await voting.isRejected(etudiant2.address)).to.be.true;
    expect(await voting.isAuthorized(etudiant2.address)).to.be.false;
    expect(await voting.isPending(etudiant2.address)).to.be.false;

    // L'étudiant refusé ne peut PAS voter
    await expect(
      voting.connect(etudiant2).vote(1)
    ).to.be.revertedWith("Vous n'etes pas approuve par l'administration");
  });

  it("3. L'admin peut RÉVOQUER un étudiant et son vote est DÉCOMPTABILISÉ", async function () {
    await voting.connect(etudiant1).requestRegistration();
    await voting.connect(admin).approveStudent(etudiant1.address);
    expect(await voting.isAuthorized(etudiant1.address)).to.be.true;

    // L'étudiant vote pour le candidat 1
    await voting.connect(etudiant1).vote(1);
    let c1 = await voting.candidates(1);
    expect(c1.voteCount).to.equal(1n);
    expect(await voting.totalVotes()).to.equal(1n);
    expect(await voting.hasVoted(etudiant1.address)).to.be.true;

    // Révocation par l'admin : son vote doit être décomptabilisé
    await voting.connect(admin).revokeStudent(etudiant1.address);
    expect(await voting.isAuthorized(etudiant1.address)).to.be.false;

    // Vérification que le vote a bien été retiré
    c1 = await voting.candidates(1);
    expect(c1.voteCount).to.equal(0n);
    expect(await voting.totalVotes()).to.equal(0n);

    // L'étudiant révoqué ne peut plus voter
    await expect(
      voting.connect(etudiant1).vote(1)
    ).to.be.revertedWith("Vous n'etes pas approuve par l'administration");
  });

  it("4. Si la transaction d'approbation échoue ou n'est pas faite, l'étudiant ne peut pas voter", async function () {
    await voting.connect(etudiant1).requestRegistration();
    // Non approuvé
    expect(await voting.isAuthorized(etudiant1.address)).to.be.false;

    await expect(
      voting.connect(etudiant1).vote(1)
    ).to.be.revertedWith("Vous n'etes pas approuve par l'administration");
  });
});
