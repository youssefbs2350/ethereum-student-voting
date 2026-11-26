// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title StudentVoting
 * @dev Plateforme de vote étudiant avec gestion complète des demandes :
 * 1. L'Étudiant demande son inscription.
 * 2. L'Admin peut soit APPROUVER, soit REFUSER la demande.
 * 3. Seuls les étudiants approuvés peuvent voter.
 * 4. L'Admin ne vote pas (neutralité).
 */
contract StudentVoting {
    address public admin;
    bool public votingOpen;
    uint256 public candidateCount;
    uint256 public totalVotes;

    struct Candidate {
        uint256 id;
        string name;
        uint256 voteCount;
    }

    mapping(uint256 => Candidate) public candidates;
    mapping(address => bool) public isPending;    // Demande en attente
    mapping(address => bool) public isAuthorized; // Validé et approuvé par l'admin
    mapping(address => bool) public isRejected;   // Refusé par l'admin
    mapping(address => bool) public hasVoted;     // A déjà voté (anti double-vote)
    mapping(address => uint256) public voterChoice; // Choix du candidat par l'étudiant

    address[] public pendingVotersList;    // Liste d'adresses en attente
    address[] public authorizedVotersList; // Liste d'adresses approuvées / whitelistées

    event CandidateAdded(uint256 id, string name);
    event RegistrationRequested(address indexed student);
    event VoterApproved(address indexed student);
    event VoterRejected(address indexed student);
    event VoterRevoked(address indexed student);
    event VoteCancelled(address indexed voter, uint256 indexed candidateId);
    event VoteCast(address indexed voter, uint256 indexed candidateId);
    event VotingStateChanged(bool isOpen);

    modifier onlyAdmin() {
        require(msg.sender == admin, "Action reservee a l'administrateur");
        _;
    }

    constructor() {
        admin = msg.sender;
        votingOpen = false;
    }

    // 1. Ajouter un candidat (Admin, uniquement si le scrutin est fermé)
    function addCandidate(string memory _name) public onlyAdmin {
        require(!votingOpen, "Impossible d'ajouter un candidat pendant le scrutin");
        require(bytes(_name).length > 0, "Nom obligatoire");
        candidateCount++;
        candidates[candidateCount] = Candidate(candidateCount, _name, 0);
        emit CandidateAdded(candidateCount, _name);
    }

    // 2. L'Étudiant DEMANDE son inscription
    function requestRegistration() public {
        require(msg.sender != admin, "L'administrateur ne peut pas voter");
        require(!isAuthorized[msg.sender], "Vous etes deja approuve sur la liste");
        require(!isPending[msg.sender], "Votre demande est deja en attente d'approbation");

        isPending[msg.sender] = true;
        isRejected[msg.sender] = false;
        pendingVotersList.push(msg.sender);
        emit RegistrationRequested(msg.sender);
    }

    // 3. L'Admin APPROUVE un étudiant
    function approveStudent(address _student) public onlyAdmin {
        require(_student != address(0), "Adresse invalide");
        require(isPending[_student], "Aucune demande en attente pour cet etudiant");

        isPending[_student] = false;
        isAuthorized[_student] = true;
        isRejected[_student] = false;
        authorizedVotersList.push(_student);
        emit VoterApproved(_student);
    }

    // 4. L'Admin REFUSE un étudiant
    function rejectStudent(address _student) public onlyAdmin {
        require(_student != address(0), "Adresse invalide");
        require(isPending[_student], "Aucune demande en attente pour cet etudiant");

        isPending[_student] = false;
        isAuthorized[_student] = false;
        isRejected[_student] = true;
        emit VoterRejected(_student);
    }

    // 5. L'Admin autorise directement une adresse (Raccourci admin)
    function authorizeVoterDirect(address _student) public onlyAdmin {
        require(_student != address(0) && _student != admin, "Adresse invalide ou admin");
        require(!isAuthorized[_student], "Cet etudiant est deja autorise");

        isPending[_student] = false;
        isAuthorized[_student] = true;
        isRejected[_student] = false;
        authorizedVotersList.push(_student);
        emit VoterApproved(_student);
    }

    // 6. L'Admin RÉVOQUE un étudiant (Retire de la whitelist et décomptabilise son vote le cas échéant)
    function revokeStudent(address _student) public onlyAdmin {
        require(_student != address(0), "Adresse invalide");
        require(isAuthorized[_student], "Cet etudiant n'est pas autorise");

        isAuthorized[_student] = false;

        // Si l'étudiant avait déjà voté, on décomptabilise son vote
        if (hasVoted[_student]) {
            uint256 chosenCandidate = voterChoice[_student];
            if (chosenCandidate > 0 && candidates[chosenCandidate].voteCount > 0) {
                candidates[chosenCandidate].voteCount--;
            }
            if (totalVotes > 0) {
                totalVotes--;
            }
            hasVoted[_student] = false;
            voterChoice[_student] = 0;
            emit VoteCancelled(_student, chosenCandidate);
        }

        emit VoterRevoked(_student);
    }

    // 7. Récupérer toutes les demandes en attente pour l'Admin
    function getPendingVoters() public view returns (address[] memory) {
        uint256 count = 0;
        for (uint256 i = 0; i < pendingVotersList.length; i++) {
            if (isPending[pendingVotersList[i]]) {
                count++;
            }
        }

        address[] memory pending = new address[](count);
        uint256 index = 0;
        for (uint256 i = 0; i < pendingVotersList.length; i++) {
            if (isPending[pendingVotersList[i]]) {
                pending[index] = pendingVotersList[i];
                index++;
            }
        }
        return pending;
    }

    // 8. Récupérer tous les étudiants actuellement autorisés (whitelistés)
    function getAuthorizedVoters() public view returns (address[] memory) {
        uint256 count = 0;
        for (uint256 i = 0; i < authorizedVotersList.length; i++) {
            if (isAuthorized[authorizedVotersList[i]]) {
                count++;
            }
        }

        address[] memory authorized = new address[](count);
        uint256 index = 0;
        for (uint256 i = 0; i < authorizedVotersList.length; i++) {
            if (isAuthorized[authorizedVotersList[i]]) {
                authorized[index] = authorizedVotersList[i];
                index++;
            }
        }
        return authorized;
    }

    // 7. Ouvrir ou Fermer le vote (Admin)
    function setVotingOpen(bool _open) public onlyAdmin {
        votingOpen = _open;
        emit VotingStateChanged(_open);
    }

    // 8. Voter (Uniquement si approuvé)
    function vote(uint256 _candidateId) public {
        require(votingOpen, "Le scrutin est ferme");
        require(msg.sender != admin, "L'administrateur est neutre et ne vote pas");
        require(isAuthorized[msg.sender], "Vous n'etes pas approuve par l'administration");
        require(!hasVoted[msg.sender], "Vous avez deja vote ! Double-vote interdit");
        require(_candidateId > 0 && _candidateId <= candidateCount, "Candidat invalide");

        hasVoted[msg.sender] = true;
        voterChoice[msg.sender] = _candidateId;
        candidates[_candidateId].voteCount++;
        totalVotes++;

        emit VoteCast(msg.sender, _candidateId);
    }

    // 9. Obtenir la liste des candidats
    function getCandidates() public view returns (Candidate[] memory) {
        Candidate[] memory list = new Candidate[](candidateCount);
        for (uint256 i = 1; i <= candidateCount; i++) {
            list[i - 1] = candidates[i];
        }
        return list;
    }
}
