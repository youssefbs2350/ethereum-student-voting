import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import contractData from './contractData.json';
import { Vote, Shield, CheckCircle, AlertCircle, Key, RefreshCw, UserCheck, Clock, UserPlus, ArrowRightLeft, XCircle, X } from 'lucide-react';

const RPC_URL = "http://127.0.0.1:8545";

/**
 * Analyse et extrait un message clair et détaillé pour les erreurs MetaMask et Ethereum
 */
const parseMetaMaskError = (err) => {
  if (!err) return { title: "Erreur inconnue", description: "Une erreur non spécifiée s'est produite." };

  const errCode = err.code ?? err.info?.error?.code;
  const errMsg = (err.message || '').toLowerCase();
  const reason = err.reason || err.shortMessage || err.info?.error?.message || '';

  // 1. Annulation / Rejet volontaire dans MetaMask (code 4001 ou ACTION_REJECTED)
  if (
    errCode === 4001 ||
    errCode === 'ACTION_REJECTED' ||
    errMsg.includes('user rejected') ||
    errMsg.includes('user denied') ||
    errMsg.includes('rejected transaction') ||
    errMsg.includes('action_rejected')
  ) {
    return {
      title: "Transaction annulée dans MetaMask",
      description: "Vous avez refusé ou fermé la demande de transaction dans MetaMask. L'opération a été annulée dans le front et sur la blockchain."
    };
  }

  // 2. Solde insuffisant pour payer les frais de gas
  if (
    errCode === 'INSUFFICIENT_FUNDS' ||
    errMsg.includes('insufficient funds') ||
    errMsg.includes('exceeds balance')
  ) {
    return {
      title: "Solde de gas insuffisant",
      description: "Votre portefeuille MetaMask ne possède pas assez d'ETH pour payer les frais de transaction."
    };
  }

  // 3. Rejet / Revert explicite du smart contract (require...)
  if (err.reason) {
    return {
      title: "Transaction rejetée par le Smart Contract",
      description: err.reason
    };
  }

  if (err.revert?.args && err.revert.args.length > 0) {
    return {
      title: "Transaction rejetée par le Smart Contract",
      description: String(err.revert.args[0])
    };
  }

  // 4. Transaction minée mais échouée on-chain (receipt.status === 0)
  if (err.receipt && err.receipt.status === 0) {
    return {
      title: "Échec de la transaction sur la Blockchain",
      description: "La transaction a été transmise mais son exécution a été annulée (revertée) par Ethereum."
    };
  }

  // 5. Erreur de connexion réseau ou RPC
  if (errCode === 'NETWORK_ERROR' || errMsg.includes('network') || errMsg.includes('connection refused') || errMsg.includes('could not detect network')) {
    return {
      title: "Erreur réseau Ethereum",
      description: "Impossible de joindre le nœud Ethereum ou connexion MetaMask déconnectée."
    };
  }

  // 6. Nettoyage de message standard
  let cleanDesc = reason || err.message || "La transaction MetaMask a échoué.";
  if (cleanDesc.length > 200) {
    cleanDesc = cleanDesc.slice(0, 200) + '...';
  }

  return {
    title: "Échec de la transaction MetaMask",
    description: cleanDesc
  };
};

export default function App() {
  const [account, setAccount] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isRejected, setIsRejected] = useState(false);
  const [hasVoted, setHasVoted] = useState(false);
  const [votingOpen, setVotingOpen] = useState(true);
  const [totalVotes, setTotalVotes] = useState(0);
  const [pendingVoters, setPendingVoters] = useState([]);
  const [authorizedVoters, setAuthorizedVoters] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  // Formulaires Admin
  const [newCandidateName, setNewCandidateName] = useState('');
  const [directStudentAddress, setDirectStudentAddress] = useState('');

  // Provider RPC local (lecture directe)
  const getRpcContract = () => {
    const provider = new ethers.JsonRpcProvider(RPC_URL);
    return new ethers.Contract(contractData.address, contractData.abi, provider);
  };

  // Obtenir le signataire actif MetaMask
  const getSignerAndAddress = async () => {
    if (!window.ethereum) throw new Error("Veuillez installer MetaMask !");
    const provider = new ethers.BrowserProvider(window.ethereum);
    const signer = await provider.getSigner();
    const addr = await signer.getAddress();
    return { provider, signer, address: addr };
  };

  // Recharger les données de la blockchain
  const loadData = async (userAcc) => {
    try {
      setLoading(true);
      // Réinitialisation préventive pour éviter les états résiduels d'un compte précédent
      setIsPending(false);
      setIsAuthorized(false);
      setIsRejected(false);
      setHasVoted(false);

      const contract = getRpcContract();

      const [cList, isOpen, tVotes, adminAddr, pendingList, authorizedList] = await Promise.all([
        contract.getCandidates(),
        contract.votingOpen(),
        contract.totalVotes(),
        contract.admin(),
        contract.getPendingVoters(),
        contract.getAuthorizedVoters ? contract.getAuthorizedVoters() : []
      ]);

      // Récupérer le statut de vote de chaque étudiant autorisé
      const authWithVoteStatus = await Promise.all(
        authorizedList.map(async (addr) => {
          const voted = await contract.hasVoted(addr);
          return { address: addr, hasVoted: voted };
        })
      );

      setCandidates(cList.map(c => ({
        id: Number(c.id),
        name: c.name,
        voteCount: Number(c.voteCount)
      })));
      setVotingOpen(isOpen);
      setTotalVotes(Number(tVotes));
      setPendingVoters(pendingList);
      setAuthorizedVoters(authWithVoteStatus);

      let activeAccount = userAcc;
      if (!activeAccount && window.ethereum) {
        try {
          const provider = new ethers.BrowserProvider(window.ethereum);
          const accounts = await provider.send("eth_accounts", []);
          if (accounts.length > 0) activeAccount = accounts[0];
        } catch (e) {}
      }

      if (activeAccount) {
        setAccount(activeAccount);
        const adminCheck = activeAccount.toLowerCase() === adminAddr.toLowerCase();
        setIsAdmin(adminCheck);

        const [pending, auth, rejected, voted] = await Promise.all([
          contract.isPending(activeAccount),
          contract.isAuthorized(activeAccount),
          contract.isRejected(activeAccount),
          contract.hasVoted(activeAccount)
        ]);
        setIsPending(pending);
        setIsAuthorized(auth);
        setIsRejected(rejected);
        setHasVoted(voted);
      } else {
        setAccount('');
        setIsAdmin(false);
        setIsPending(false);
        setIsAuthorized(false);
        setIsRejected(false);
        setHasVoted(false);
      }
    } catch (err) {
      console.error("Erreur chargement blockchain :", err);
    } finally {
      setLoading(false);
    }
  };

  // Connexion MetaMask
  const connectWallet = async () => {
    if (!window.ethereum) {
      setStatusMessage({
        type: 'error',
        title: "MetaMask introuvable",
        description: "Veuillez installer l'extension MetaMask pour interagir avec le smart contract."
      });
      return;
    }
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const accounts = await provider.send("eth_requestAccounts", []);
      if (accounts.length > 0) {
        setAccount(accounts[0]);
        await loadData(accounts[0]);
        setStatusMessage({
          type: 'success',
          title: "MetaMask connecté",
          description: `Compte actif : ${accounts[0].substring(0, 6)}...${accounts[0].substring(accounts[0].length - 4)}`
        });
      }
    } catch (err) {
      console.error("Erreur connexion MetaMask :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
    }
  };

  // Changer de compte MetaMask
  const handleChangeAccount = async () => {
    if (!window.ethereum) return;
    try {
      const permissions = await window.ethereum.request({
        method: 'wallet_requestPermissions',
        params: [{ eth_accounts: {} }]
      });
      const accountsPermission = permissions.find(p => p.parentCapability === 'eth_accounts');
      if (accountsPermission && accountsPermission.caveats) {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const signer = await provider.getSigner();
        const addr = await signer.getAddress();
        setAccount(addr);
        await loadData(addr);
      }
    } catch (err) {
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
      try {
        const { address } = await getSignerAndAddress();
        setAccount(address);
        await loadData(address);
      } catch (e) {}
    }
  };

  useEffect(() => {
    if (window.ethereum) {
      window.ethereum.on('accountsChanged', (accs) => {
        if (accs.length > 0) {
          setAccount(accs[0]);
          loadData(accs[0]);
        } else {
          setAccount('');
          setIsAdmin(false);
          setIsPending(false);
          setIsAuthorized(false);
          setIsRejected(false);
          setHasVoted(false);
        }
      });

      window.ethereum.on('chainChanged', () => {
        loadData();
      });
    }
    loadData();
  }, []);

  // 1. Action : Demande d'inscription
  const handleRequestRegistration = async () => {
    try {
      setActionLoading(true);
      const { signer, address } = await getSignerAndAddress();

      setStatusMessage({
        type: 'info',
        title: "Demande d'inscription en cours",
        description: `Veuillez confirmer la transaction dans MetaMask (${address.substring(0, 6)}...)...`
      });

      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.requestRegistration({ gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Validation en cours",
        description: "Transaction envoyée. Validation du bloc sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("La transaction a été rejetée sur la blockchain (status: 0).");
      }

      setStatusMessage({
        type: 'success',
        title: "Demande transmise",
        description: "Demande enregistrée avec succès ! En attente de décision de l'Administration."
      });
      await loadData(address);
    } catch (err) {
      console.error("Erreur handleRequestRegistration :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 2. Action Admin : APPROUVER un étudiant
  const handleApproveStudent = async (studentAddress) => {
    try {
      setActionLoading(true);
      setStatusMessage({
        type: 'info',
        title: "Approbation en cours",
        description: `Veuillez confirmer l'approbation de ${studentAddress.substring(0, 6)}... dans MetaMask.`
      });

      const { signer } = await getSignerAndAddress();
      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.approveStudent(studentAddress, { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Validation en cours",
        description: "Transaction envoyée. Enregistrement de l'approbation sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("L'approbation a échoué sur la blockchain (status: 0).");
      }

      setStatusMessage({
        type: 'success',
        title: "Étudiant approuvé",
        description: `Étudiant ${studentAddress.substring(0, 6)}... approuvé avec succès !`
      });
      await loadData();
    } catch (err) {
      console.error("Erreur handleApproveStudent :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: `${parsed.description} L'approbation a été annulée : l'étudiant reste en attente et NE PEUT PAS voter.`
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 3. Action Admin : REFUSER un étudiant
  const handleRejectStudent = async (studentAddress) => {
    try {
      setActionLoading(true);
      setStatusMessage({
        type: 'info',
        title: "Refus en cours",
        description: `Veuillez confirmer le refus de ${studentAddress.substring(0, 6)}... dans MetaMask.`
      });

      const { signer } = await getSignerAndAddress();
      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.rejectStudent(studentAddress, { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Validation en cours",
        description: "Enregistrement du refus sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("Le refus a échoué sur la blockchain (status: 0).");
      }

      setStatusMessage({
        type: 'success',
        title: "Demande refusée",
        description: `L'inscription de l'étudiant ${studentAddress.substring(0, 6)}... a été refusée.`
      });
      await loadData();
    } catch (err) {
      console.error("Erreur handleRejectStudent :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 4. Action : Voter pour un candidat
  const handleVote = async (candidateId) => {
    try {
      setActionLoading(true);
      const { signer, address: currentSender } = await getSignerAndAddress();

      if (currentSender.toLowerCase() !== account.toLowerCase()) {
        setAccount(currentSender);
        await loadData(currentSender);
      }

      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);

      const adminAddr = await contract.admin();
      if (currentSender.toLowerCase() === adminAddr.toLowerCase()) {
        setStatusMessage({
          type: 'error',
          title: "Vote non autorisé",
          description: "L'Administrateur ne peut pas voter (principe de neutralité). Utilisez un compte Étudiant."
        });
        return;
      }

      const isAuth = await contract.isAuthorized(currentSender);
      if (!isAuth) {
        const isRej = await contract.isRejected(currentSender);
        if (isRej) {
          setStatusMessage({
            type: 'error',
            title: "Inscription refusée",
            description: "Votre demande d'inscription a été refusée par l'Administration."
          });
        } else {
          setStatusMessage({
            type: 'error',
            title: "Inscription requise",
            description: "Vous devez être approuvé par l'Administration avant de voter."
          });
        }
        return;
      }

      const alreadyVoted = await contract.hasVoted(currentSender);
      if (alreadyVoted) {
        setStatusMessage({
          type: 'error',
          title: "Double-vote impossible",
          description: "Vous avez DÉJÀ voté ! Le double-vote est strictement interdit."
        });
        return;
      }

      setStatusMessage({
        type: 'info',
        title: "Confirmation MetaMask",
        description: `Confirmez votre vote dans MetaMask (${currentSender.substring(0, 6)}...)...`
      });

      const tx = await contract.vote(candidateId, { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Scellement du vote",
        description: "Transaction envoyée ! Enregistrement du vote sur la blockchain Ethereum..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("La transaction de vote a échoué sur la blockchain (status: 0).");
      }

      setStatusMessage({
        type: 'success',
        title: "Vote validé avec succès",
        description: "Votre vote est scellé sur la Blockchain de manière définitive et sécurisée !"
      });
      await loadData(currentSender);
    } catch (err) {
      console.error("Erreur handleVote :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
      // Synchroniser immédiatement le front avec la blockchain pour garantir aucun état erroné
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 5. Action Admin : Ajouter un candidat
  const handleAddCandidate = async (e) => {
    e.preventDefault();
    if (!newCandidateName.trim()) return;
    try {
      setActionLoading(true);
      setStatusMessage({
        type: 'info',
        title: "Confirmation requise",
        description: "Veuillez confirmer l'ajout dans MetaMask..."
      });

      const { signer } = await getSignerAndAddress();
      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.addCandidate(newCandidateName.trim(), { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Enregistrement en cours",
        description: "Validation de l'ajout sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("La transaction a été rejetée sur la blockchain (status: 0).");
      }

      setNewCandidateName('');
      setStatusMessage({
        type: 'success',
        title: "Candidat ajouté",
        description: "Nouveau candidat enregistré avec succès !"
      });
      await loadData();
    } catch (err) {
      console.error("Erreur handleAddCandidate :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 6. Action Admin : Autoriser directement une adresse (Whitelist directe)
  const handleDirectAuthorize = async (e) => {
    e.preventDefault();
    const cleanAddr = directStudentAddress.trim();
    if (!ethers.isAddress(cleanAddr)) {
      setStatusMessage({
        type: 'error',
        title: "Adresse invalide",
        description: "Veuillez saisir une adresse Ethereum hexadécimale valide."
      });
      return;
    }

    if (authorizedVoters.some(item => (item.address || item).toLowerCase() === cleanAddr.toLowerCase())) {
      setStatusMessage({
        type: 'error',
        title: "Étudiant déjà autorisé",
        description: `L'adresse ${cleanAddr.substring(0, 6)}... est déjà présente sur la liste des étudiants autorisés (whitelist).`
      });
      return;
    }

    try {
      setActionLoading(true);
      setStatusMessage({
        type: 'info',
        title: "Confirmation requise",
        description: `Veuillez valider l'autorisation de ${cleanAddr.substring(0, 6)}... dans MetaMask...`
      });

      const { signer } = await getSignerAndAddress();
      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.authorizeVoterDirect(cleanAddr, { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Validation en cours",
        description: "Enregistrement de l'autorisation sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("La transaction a échoué sur la blockchain (status: 0).");
      }

      setDirectStudentAddress('');
      setStatusMessage({
        type: 'success',
        title: "Étudiant autorisé (Whitelisté)",
        description: `L'adresse ${cleanAddr.substring(0, 6)}... a été ajoutée à la whitelist avec succès !`
      });
      await loadData();
    } catch (err) {
      console.error("Erreur handleDirectAuthorize :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: `${parsed.description} L'étudiant N'A PAS été autorisé à voter.`
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 7. Action Admin : RÉVOQUER un étudiant (Retirer de la whitelist et décomptabiliser son vote)
  const handleRevokeStudent = async (studentAddress) => {
    try {
      setActionLoading(true);
      setStatusMessage({
        type: 'info',
        title: "Révocation en cours",
        description: `Veuillez confirmer la révocation de ${studentAddress.substring(0, 6)}... dans MetaMask.`
      });

      const { signer } = await getSignerAndAddress();
      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.revokeStudent(studentAddress, { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Validation en cours",
        description: "Enregistrement de la révocation et décomptabilisation du vote sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("La révocation a échoué sur la blockchain (status: 0).");
      }

      setStatusMessage({
        type: 'success',
        title: "Autorisation révoquée & Vote décomptabilisé",
        description: `L'étudiant ${studentAddress.substring(0, 6)}... a été révoqué avec succès. S'il avait déjà voté, sa voix a été décomptabilisée du scrutin !`
      });
      await loadData();
    } catch (err) {
      console.error("Erreur handleRevokeStudent :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: `${parsed.description} Le statut de l'étudiant reste inchangé.`
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  // 8. Action Admin : Ouvrir / Fermer le scrutin
  const toggleVotingState = async () => {
    try {
      setActionLoading(true);
      setStatusMessage({
        type: 'info',
        title: "Confirmation requise",
        description: "Veuillez confirmer le changement d'état du scrutin dans MetaMask..."
      });

      const { signer } = await getSignerAndAddress();
      const contract = new ethers.Contract(contractData.address, contractData.abi, signer);
      const tx = await contract.setVotingOpen(!votingOpen, { gasLimit: 300000 });

      setStatusMessage({
        type: 'info',
        title: "Validation en cours",
        description: "Mise à jour du scrutin sur la blockchain..."
      });

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error("La transaction a échoué sur la blockchain (status: 0).");
      }

      setStatusMessage({
        type: 'success',
        title: "Statut mis à jour",
        description: votingOpen ? "Scrutin fermé avec succès." : "Scrutin ouvert aux votes !"
      });
      await loadData();
    } catch (err) {
      console.error("Erreur toggleVotingState :", err);
      const parsed = parseMetaMaskError(err);
      setStatusMessage({
        type: 'error',
        title: parsed.title,
        description: parsed.description
      });
      await loadData();
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '900px', margin: '40px auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif', color: '#f3f4f6' }}>
      
      {/* 1. EN-TÊTE */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #374151', paddingBottom: '20px', flexWrap: 'wrap', gap: '15px' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '10px', color: '#ffffff' }}>
            <Vote size={32} color="#818cf8" />
            Vote Étudiant Blockchain
          </h1>
          <p style={{ margin: '6px 0 0 0', color: '#9ca3af', fontSize: '0.9rem' }}>
            Workflow complet : Demande Étudiant ➔ Décision Admin (Approuver / Refuser) ➔ Vote
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {account ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ backgroundColor: '#1e293b', padding: '8px 14px', borderRadius: '10px', fontSize: '0.88rem', border: '1px solid #334155', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>Compte : <strong>{account.substring(0, 6)}...{account.substring(account.length - 4)}</strong></span>
                {isAdmin ? (
                  <span style={{ backgroundColor: '#dc2626', color: '#fff', fontSize: '0.72rem', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>ADMIN</span>
                ) : (
                  <span style={{ backgroundColor: '#10b981', color: '#fff', fontSize: '0.72rem', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>ÉTUDIANT</span>
                )}
              </div>

              <button
                onClick={handleChangeAccount}
                title="Changer de compte MetaMask"
                style={{
                  backgroundColor: '#3b82f6',
                  color: '#ffffff',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  fontWeight: 600,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <ArrowRightLeft size={14} /> Changer de compte
              </button>
            </div>
          ) : (
            <button
              onClick={connectWallet}
              style={{
                backgroundColor: '#6366f1',
                color: '#ffffff',
                padding: '10px 18px',
                borderRadius: '8px',
                border: 'none',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.9rem',
                boxShadow: '0 4px 12px rgba(99, 102, 241, 0.4)'
              }}
            >
              <Key size={18} /> Connecter MetaMask
            </button>
          )}

          <button
            onClick={() => loadData()}
            disabled={loading || actionLoading}
            title="Actualiser les données"
            style={{
              padding: '10px',
              borderRadius: '8px',
              backgroundColor: '#1e293b',
              color: '#cbd5e1',
              border: '1px solid #334155',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* 2. STATUT DU SCRUTIN & ÉLIGIBILITÉ */}
      <div style={{
        marginTop: '24px',
        padding: '18px 24px',
        borderRadius: '12px',
        backgroundColor: votingOpen ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
        border: `1px solid ${votingOpen ? '#10b981' : '#ef4444'}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.95rem', fontWeight: 'bold', color: '#ffffff' }}>Statut du scrutin :</span>
            <span style={{ color: votingOpen ? '#34d399' : '#f87171', fontWeight: 800 }}>
              {votingOpen ? "🟢 Scrutin Ouvert aux Votes" : "🔴 Scrutin Clôturé"}
            </span>
          </div>
          <div style={{ fontSize: '0.85rem', color: '#cbd5e1', marginTop: '4px' }}>
            Suffrages exprimés : <strong style={{ color: '#ffffff' }}>{totalVotes} vote(s)</strong>
          </div>
        </div>

        {/* Badge selon l'utilisateur */}
        {account && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {isAdmin ? (
              <span style={{ color: '#f87171', fontWeight: 'bold', backgroundColor: 'rgba(239, 68, 68, 0.2)', padding: '6px 12px', borderRadius: '6px' }}>
                👑 Admin / Université (Organisateur neutre)
              </span>
            ) : hasVoted ? (
              <span style={{ color: '#34d399', fontWeight: 'bold', backgroundColor: 'rgba(16, 185, 129, 0.2)', padding: '6px 12px', borderRadius: '6px' }}>
                ✅ Votre vote est scellé sur la Blockchain !
              </span>
            ) : isAuthorized ? (
              <span style={{ color: '#38bdf8', fontWeight: 'bold', backgroundColor: 'rgba(56, 189, 248, 0.15)', padding: '6px 12px', borderRadius: '6px' }}>
                ✅ Inscription approuvée ! Vous pouvez voter.
              </span>
            ) : isPending ? (
              <span style={{ color: '#f59e0b', fontWeight: 'bold', backgroundColor: 'rgba(245, 158, 11, 0.15)', padding: '6px 12px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={16} /> Demande en attente de décision Admin
              </span>
            ) : isRejected ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ color: '#ef4444', fontWeight: 'bold', backgroundColor: 'rgba(239, 68, 68, 0.2)', padding: '6px 12px', borderRadius: '6px' }}>
                  🚫 Inscription refusée par l'Administration
                </span>
                <button
                  onClick={handleRequestRegistration}
                  disabled={actionLoading}
                  style={{ backgroundColor: '#374151', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '6px', fontSize: '0.78rem', cursor: 'pointer' }}
                >
                  Refaire une demande
                </button>
              </div>
            ) : (
              <button
                onClick={handleRequestRegistration}
                disabled={actionLoading}
                style={{
                  backgroundColor: '#0284c7',
                  color: '#ffffff',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  fontWeight: 'bold',
                  fontSize: '0.85rem',
                  cursor: actionLoading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  opacity: actionLoading ? 0.6 : 1
                }}
              >
                <UserPlus size={16} /> Demander mon inscription
              </button>
            )}
          </div>
        )}
      </div>

      {/* Message de notification d'état de transaction */}
      {statusMessage && (
        <div style={{
          marginTop: '16px',
          padding: '14px 18px',
          borderRadius: '10px',
          backgroundColor: statusMessage.type === 'error'
            ? 'rgba(239, 68, 68, 0.15)'
            : statusMessage.type === 'success'
            ? 'rgba(16, 185, 129, 0.15)'
            : 'rgba(59, 130, 246, 0.15)',
          border: `1px solid ${
            statusMessage.type === 'error'
              ? '#ef4444'
              : statusMessage.type === 'success'
              ? '#10b981'
              : '#3b82f6'
          }`,
          boxShadow: statusMessage.type === 'error'
            ? '0 4px 14px rgba(239, 68, 68, 0.25)'
            : '0 4px 14px rgba(0, 0, 0, 0.2)',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ marginTop: '2px', flexShrink: 0 }}>
              {statusMessage.type === 'error' ? (
                <XCircle size={22} color="#f87171" />
              ) : statusMessage.type === 'success' ? (
                <CheckCircle size={22} color="#34d399" />
              ) : (
                <RefreshCw size={22} color="#60a5fa" className="animate-spin" />
              )}
            </div>
            <div>
              {statusMessage.title && (
                <div style={{
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  color: statusMessage.type === 'error'
                    ? '#fca5a5'
                    : statusMessage.type === 'success'
                    ? '#86efac'
                    : '#93c5fd',
                  marginBottom: '4px'
                }}>
                  {statusMessage.title}
                </div>
              )}
              <div style={{
                fontSize: '0.88rem',
                color: statusMessage.type === 'error'
                  ? '#fee2e2'
                  : statusMessage.type === 'success'
                  ? '#dcfce7'
                  : '#dbeafe',
                lineHeight: 1.45
              }}>
                {statusMessage.description || statusMessage.text}
              </div>
            </div>
          </div>

          <button
            onClick={() => setStatusMessage(null)}
            title="Fermer cette notification"
            style={{
              backgroundColor: 'transparent',
              border: 'none',
              color: '#9ca3af',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '4px',
              flexShrink: 0
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* 3. LISTE DES CANDIDATS */}
      <div style={{ marginTop: '36px' }}>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 700, marginBottom: '18px', color: '#ffffff' }}>
          Listes & Candidats en Élection ({candidates.length})
        </h2>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '20px' }}>
          {candidates.map((cand) => (
            <div
              key={cand.id}
              style={{
                backgroundColor: '#1e293b',
                border: '1px solid #334155',
                borderRadius: '14px',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
                gap: '18px'
              }}
            >
              <div>
                <span style={{ fontSize: '0.75rem', color: '#818cf8', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  CANDIDAT #{cand.id}
                </span>
                <h3 style={{ margin: '8px 0', fontSize: '1.25rem', fontWeight: 700, color: '#ffffff' }}>
                  {cand.name}
                </h3>
                <div style={{ fontSize: '1rem', color: '#34d399', fontWeight: 800, marginTop: '12px' }}>
                  {cand.voteCount} voix obtenue(s)
                </div>
              </div>

              <button
                onClick={() => handleVote(cand.id)}
                disabled={!votingOpen || isAdmin || !isAuthorized || hasVoted || actionLoading}
                style={{
                  backgroundColor: (!votingOpen || isAdmin || !isAuthorized || hasVoted || actionLoading) ? '#374151' : '#10b981',
                  color: (!votingOpen || isAdmin || !isAuthorized || hasVoted || actionLoading) ? '#9ca3af' : '#ffffff',
                  padding: '12px',
                  borderRadius: '8px',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  cursor: (!votingOpen || isAdmin || !isAuthorized || hasVoted || actionLoading) ? 'not-allowed' : 'pointer',
                  width: '100%',
                  boxShadow: (votingOpen && !isAdmin && isAuthorized && !hasVoted && !actionLoading) ? '0 4px 15px rgba(16, 185, 129, 0.4)' : 'none',
                  opacity: actionLoading ? 0.6 : 1
                }}
              >
                {isAdmin
                  ? "L'Admin ne vote pas"
                  : hasVoted
                  ? "Vote Déjà Enregistré"
                  : isPending
                  ? "En attente de décision"
                  : isRejected
                  ? "Inscription Refusée"
                  : !isAuthorized
                  ? "Demandez votre inscription"
                  : !votingOpen
                  ? "Scrutin Fermé"
                  : actionLoading
                  ? "⏳ Traitement..."
                  : "Voter pour ce candidat"}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 4. ESPACE ADMINISTRATION (RÉSERVÉ À L'ADMIN) */}
      {isAdmin && (
        <div style={{ marginTop: '45px', padding: '24px', borderRadius: '14px', backgroundColor: '#111827', border: '1px solid #dc2626' }}>
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 16px 0', color: '#f87171', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield size={22} color="#ef4444" />
            Espace Administration (Université)
          </h3>

          <div style={{ marginBottom: '24px' }}>
            <button
              onClick={toggleVotingState}
              disabled={actionLoading}
              style={{
                backgroundColor: votingOpen ? '#dc2626' : '#059669',
                color: '#fff',
                padding: '10px 18px',
                borderRadius: '8px',
                border: 'none',
                cursor: actionLoading ? 'not-allowed' : 'pointer',
                fontWeight: 700,
                fontSize: '0.88rem',
                opacity: actionLoading ? 0.6 : 1
              }}
            >
              {votingOpen ? "🔴 Clôturer le scrutin" : "🟢 Ouvrir le scrutin"}
            </button>
          </div>

          {/* LISTE DES DEMANDES ÉTUDIANTS : APPROUVER OU REFUSER */}
          <div style={{ backgroundColor: '#1e293b', borderRadius: '10px', padding: '18px', marginBottom: '24px', border: '1px solid #334155' }}>
            <h4 style={{ fontSize: '1rem', fontWeight: 700, color: '#f59e0b', margin: '0 0 12px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={18} /> Demandes d'inscription en attente d'approbation ({pendingVoters.length})
            </h4>

            {pendingVoters.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: '#94a3b8', margin: 0 }}>
                Aucune demande en attente pour le moment.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {pendingVoters.map((studentAddr, idx) => (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0f172a', padding: '12px 14px', borderRadius: '8px', border: '1px solid #334155', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '0.85rem', fontFamily: 'monospace', color: '#cbd5e1' }}>
                      {studentAddr}
                    </span>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {/* BOUTON APPROUVER */}
                      <button
                        onClick={() => handleApproveStudent(studentAddr)}
                        disabled={actionLoading}
                        style={{
                          backgroundColor: '#10b981',
                          color: '#ffffff',
                          border: 'none',
                          padding: '6px 14px',
                          borderRadius: '6px',
                          fontWeight: 'bold',
                          fontSize: '0.8rem',
                          cursor: actionLoading ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <CheckCircle size={14} /> Approuver
                      </button>

                      {/* BOUTON REFUSER */}
                      <button
                        onClick={() => handleRejectStudent(studentAddr)}
                        disabled={actionLoading}
                        style={{
                          backgroundColor: '#ef4444',
                          color: '#ffffff',
                          border: 'none',
                          padding: '6px 14px',
                          borderRadius: '6px',
                          fontWeight: 'bold',
                          fontSize: '0.8rem',
                          cursor: actionLoading ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <XCircle size={14} /> Refuser
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* LISTE DES ÉTUDIANTS AUTORISÉS (WHITELIST OFFICIELLE) AVEC OPTION DE RÉVOCATION */}
          <div style={{ backgroundColor: '#1e293b', borderRadius: '10px', padding: '18px', marginBottom: '24px', border: '1px solid #10b981' }}>
            <h4 style={{ fontSize: '1rem', fontWeight: 700, color: '#34d399', margin: '0 0 12px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <UserCheck size={18} /> Étudiants inscrits sur la Whitelist ({authorizedVoters.length})
            </h4>

            {authorizedVoters.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: '#94a3b8', margin: 0 }}>
                Aucun étudiant n'est actuellement inscrit sur la whitelist. Seules les personnes approuvées avec une transaction validée apparaîtront ici.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {authorizedVoters.map((item, idx) => {
                  const addr = typeof item === 'object' ? item.address : item;
                  const voted = typeof item === 'object' ? item.hasVoted : false;

                  return (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0f172a', padding: '12px 14px', borderRadius: '8px', border: '1px solid #334155', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.85rem', fontFamily: 'monospace', color: '#e2e8f0' }}>
                          {addr}
                        </span>
                        <span style={{ backgroundColor: 'rgba(16, 185, 129, 0.2)', color: '#34d399', fontSize: '0.72rem', padding: '2px 8px', borderRadius: '4px', fontWeight: 'bold' }}>
                          AUTORISÉ
                        </span>
                        {voted ? (
                          <span style={{ backgroundColor: 'rgba(168, 85, 247, 0.2)', color: '#c084fc', fontSize: '0.72rem', padding: '2px 8px', borderRadius: '4px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            🗳️ Vote exprimé
                          </span>
                        ) : (
                          <span style={{ backgroundColor: 'rgba(100, 116, 139, 0.2)', color: '#94a3b8', fontSize: '0.72rem', padding: '2px 8px', borderRadius: '4px', fontWeight: 'bold' }}>
                            Pas encore voté
                          </span>
                        )}
                      </div>

                      <button
                        onClick={() => handleRevokeStudent(addr)}
                        disabled={actionLoading}
                        title={voted ? "Retirer de la whitelist et décomptabiliser son vote" : "Retirer cet étudiant de la whitelist"}
                        style={{
                          backgroundColor: '#dc2626',
                          color: '#ffffff',
                          border: 'none',
                          padding: '6px 12px',
                          borderRadius: '6px',
                          fontWeight: 'bold',
                          fontSize: '0.78rem',
                          cursor: actionLoading ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <XCircle size={14} /> {voted ? "Révoquer & Annuler vote" : "Révoquer"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
            
            {/* Formulaire ajout candidat */}
            <form onSubmit={handleAddCandidate} style={{ display: 'flex', flexDirection: 'column', gap: '8px', opacity: votingOpen ? 0.5 : 1 }}>
              <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: '#e2e8f0' }}>
                Ajouter un candidat :
                {votingOpen && <span style={{ color: '#f59e0b', fontWeight: 'normal', fontSize: '0.78rem', marginLeft: '8px' }}>⚠️ Fermez le scrutin pour ajouter un candidat</span>}
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder={votingOpen ? "Scrutin ouvert — ajout impossible" : "Nom du candidat ou de la liste"}
                  value={newCandidateName}
                  onChange={(e) => setNewCandidateName(e.target.value)}
                  disabled={votingOpen}
                  style={{ flex: 1, padding: '10px', borderRadius: '8px', backgroundColor: votingOpen ? '#0f172a' : '#1e293b', border: '1px solid #475569', color: votingOpen ? '#64748b' : '#ffffff', fontSize: '0.88rem', cursor: votingOpen ? 'not-allowed' : 'text' }}
                  required
                />
                <button
                  type="submit"
                  disabled={actionLoading || votingOpen}
                  style={{ backgroundColor: votingOpen ? '#374151' : '#6366f1', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 16px', cursor: (actionLoading || votingOpen) ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
                >
                  Ajouter
                </button>
              </div>
            </form>

            {/* Formulaire autoriser direct */}
            <form onSubmit={handleDirectAuthorize} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: '#e2e8f0' }}>Autoriser directement une adresse :</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="0x Adresse MetaMask"
                  value={directStudentAddress}
                  onChange={(e) => setDirectStudentAddress(e.target.value)}
                  style={{ flex: 1, padding: '10px', borderRadius: '8px', backgroundColor: '#1e293b', border: '1px solid #475569', color: '#ffffff', fontSize: '0.88rem' }}
                  required
                />
                <button
                  type="submit"
                  disabled={actionLoading}
                  style={{ backgroundColor: '#10b981', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 16px', cursor: 'pointer', fontWeight: 'bold' }}
                >
                  Autoriser
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* PIED DE PAGE */}
      <div style={{ textAlign: 'center', marginTop: '45px', padding: '20px 0', borderTop: '1px solid #374151', color: '#64748b', fontSize: '0.85rem' }}>
        CampusVote • Smart Contract Solidity 0.8.20 • Ethereum Localhost (31337)
      </div>

    </div>
  );
}
