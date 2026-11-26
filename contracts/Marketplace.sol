// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title Marketplace
 * @dev Contrat intelligent E-Commerce avec gestion Escrow (Tiers de confiance)
 * Permet des échanges sécurisés entre au moins 2 entités (Vendeur et Acheteur).
 */
contract Marketplace {
    enum ProductStatus { Available, Purchased, Delivered, Cancelled }

    struct Product {
        uint256 id;
        string name;
        string description;
        uint256 price; // en wei
        string imageUrl;
        string category;
        address payable seller;
        address payable buyer;
        ProductStatus status;
        uint256 createdAt;
    }

    uint256 private _productCounter;
    mapping(uint256 => Product) public products;
    
    // Verrou contre les attaques de réentrance
    bool private _locked;
    modifier nonReentrant() {
        require(!_locked, "ReentrancyGuard: appel reentrant refuse");
        _locked = true;
        _;
        _locked = false;
    }

    // Événements pour tracer tous les mouvements blockchain
    event ProductListed(
        uint256 indexed id,
        string name,
        uint256 price,
        address indexed seller
    );

    event ProductPurchased(
        uint256 indexed id,
        address indexed buyer,
        address indexed seller,
        uint256 price
    );

    event DeliveryConfirmed(
        uint256 indexed id,
        address indexed buyer,
        address indexed seller,
        uint256 price
    );

    event ProductCancelled(
        uint256 indexed id,
        address indexed seller
    );

    event OrderRefunded(
        uint256 indexed id,
        address indexed buyer,
        uint256 amount
    );

    /// @notice Entité 1 (Vendeur) : Met en vente un article
    function listProduct(
        string memory name,
        string memory description,
        uint256 price,
        string memory imageUrl,
        string memory category
    ) external returns (uint256) {
        require(bytes(name).length > 0, "Le nom ne peut pas etre vide");
        require(price > 0, "Le prix doit etre superieur a 0");

        _productCounter++;
        uint256 productId = _productCounter;

        products[productId] = Product({
            id: productId,
            name: name,
            description: description,
            price: price,
            imageUrl: imageUrl,
            category: category,
            seller: payable(msg.sender),
            buyer: payable(address(0)),
            status: ProductStatus.Available,
            createdAt: block.timestamp
        });

        emit ProductListed(productId, name, price, msg.sender);
        return productId;
    }

    /// @notice Entité 2 (Acheteur) : Achète l'article avec envoi d'ETH (fonds sécurisés dans le smart contract)
    function buyProduct(uint256 id) external payable nonReentrant {
        Product storage product = products[id];
        require(product.id > 0 && product.id <= _productCounter, "Produit inexistant");
        require(product.status == ProductStatus.Available, "Produit non disponible a la vente");
        require(msg.value == product.price, "Le montant envoye doit correspondre exactement au prix");
        require(msg.sender != product.seller, "Le vendeur ne peut pas acheter son propre produit");

        product.buyer = payable(msg.sender);
        product.status = ProductStatus.Purchased;

        emit ProductPurchased(id, msg.sender, product.seller, msg.value);
    }

    /// @notice Entité 2 (Acheteur) : Confirme la réception du produit, ce qui transfère les ETH au Vendeur
    function confirmDelivery(uint256 id) external nonReentrant {
        Product storage product = products[id];
        require(product.id > 0 && product.id <= _productCounter, "Produit inexistant");
        require(product.status == ProductStatus.Purchased, "Produit non achete ou deja livre");
        require(msg.sender == product.buyer, "Seul l'acheteur peut confirmer la livraison");

        product.status = ProductStatus.Delivered;
        uint256 amountToTransfer = product.price;

        (bool success, ) = product.seller.call{value: amountToTransfer}("");
        require(success, "Le transfert au vendeur a echoue");

        emit DeliveryConfirmed(id, product.buyer, product.seller, amountToTransfer);
    }

    /// @notice Entité 1 (Vendeur) : Peut annuler son annonce si l'article n'est pas encore acheté
    function cancelListing(uint256 id) external nonReentrant {
        Product storage product = products[id];
        require(product.id > 0 && product.id <= _productCounter, "Produit inexistant");
        require(msg.sender == product.seller, "Seul le vendeur peut annuler l'annonce");
        require(product.status == ProductStatus.Available, "Impossible d'annuler une annonce deja achetee");

        product.status = ProductStatus.Cancelled;

        emit ProductCancelled(id, msg.sender);
    }

    /// @notice Entité 1 (Vendeur) : Rembourser l'acheteur en cas de problème de livraison
    function refundBuyer(uint256 id) external nonReentrant {
        Product storage product = products[id];
        require(product.id > 0 && product.id <= _productCounter, "Produit inexistant");
        require(product.status == ProductStatus.Purchased, "Aucune commande en attente a rembourser");
        require(msg.sender == product.seller, "Seul le vendeur peut declencher le remboursement");

        product.status = ProductStatus.Cancelled;
        uint256 refundAmount = product.price;

        (bool success, ) = product.buyer.call{value: refundAmount}("");
        require(success, "Echec du remboursement");

        emit OrderRefunded(id, product.buyer, refundAmount);
    }

    /// @notice Récupérer le nombre total d'articles créés
    function getProductCount() external view returns (uint256) {
        return _productCounter;
    }

    /// @notice Récupérer la liste complète des articles
    function getAllProducts() external view returns (Product[] memory) {
        Product[] memory items = new Product[](_productCounter);
        for (uint256 i = 1; i <= _productCounter; i++) {
            items[i - 1] = products[i];
        }
        return items;
    }
}
