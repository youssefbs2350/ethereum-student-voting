const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Marketplace Smart Contract - 2 Entities Flow", function () {
  let marketplace;
  let seller;
  let buyer;
  let otherAccount;

  const PRODUCT_NAME = "Casque Audio Sans Fil";
  const PRODUCT_DESC = "Casque haut de gamme à réduction de bruit active";
  const PRODUCT_PRICE = ethers.parseEther("1.0"); // 1 ETH
  const PRODUCT_IMG = "https://images.unsplash.com/photo-1505740420928-5e560c06d30e";
  const PRODUCT_CAT = "Électronique";

  beforeEach(async function () {
    [seller, buyer, otherAccount] = await ethers.getSigners();

    const MarketplaceFactory = await ethers.getContractFactory("Marketplace");
    marketplace = await MarketplaceFactory.deploy();
    await marketplace.waitForDeployment();
  });

  it("1. L'Entité 1 (Vendeur) peut publier un produit", async function () {
    const tx = await marketplace.connect(seller).listProduct(
      PRODUCT_NAME,
      PRODUCT_DESC,
      PRODUCT_PRICE,
      PRODUCT_IMG,
      PRODUCT_CAT
    );
    await tx.wait();

    expect(await marketplace.getProductCount()).to.equal(1n);

    const product = await marketplace.products(1);
    expect(product.name).to.equal(PRODUCT_NAME);
    expect(product.price).to.equal(PRODUCT_PRICE);
    expect(product.seller).to.equal(seller.address);
    expect(product.buyer).to.equal(ethers.ZeroAddress);
    expect(product.status).to.equal(0n); // Available
  });

  it("2. L'Entité 2 (Acheteur) achète le produit (les fonds entrent sous séquestre)", async function () {
    // Vendeur liste
    await marketplace.connect(seller).listProduct(
      PRODUCT_NAME,
      PRODUCT_DESC,
      PRODUCT_PRICE,
      PRODUCT_IMG,
      PRODUCT_CAT
    );

    // Acheteur achète avec 1 ETH
    const initialContractBalance = await ethers.provider.getBalance(await marketplace.getAddress());
    expect(initialContractBalance).to.equal(0n);

    const buyTx = await marketplace.connect(buyer).buyProduct(1, { value: PRODUCT_PRICE });
    await buyTx.wait();

    // Vérifier que le smart contract détient maintenant 1 ETH
    const contractBalance = await ethers.provider.getBalance(await marketplace.getAddress());
    expect(contractBalance).to.equal(PRODUCT_PRICE);

    // Vérifier le statut du produit
    const product = await marketplace.products(1);
    expect(product.buyer).to.equal(buyer.address);
    expect(product.status).to.equal(1n); // Purchased
  });

  it("3. L'Acheteur confirme la livraison et le Vendeur reçoit les 1 ETH", async function () {
    // 1. Vendeur publie
    await marketplace.connect(seller).listProduct(
      PRODUCT_NAME,
      PRODUCT_DESC,
      PRODUCT_PRICE,
      PRODUCT_IMG,
      PRODUCT_CAT
    );

    // 2. Acheteur achète
    await marketplace.connect(buyer).buyProduct(1, { value: PRODUCT_PRICE });

    // Enregistrer le solde du vendeur avant confirmation
    const sellerBalanceBefore = await ethers.provider.getBalance(seller.address);

    // 3. Acheteur confirme réception
    const confirmTx = await marketplace.connect(buyer).confirmDelivery(1);
    await confirmTx.wait();

    // Vérifier le solde du contrat (0 ETH car libéré au vendeur)
    const contractBalance = await ethers.provider.getBalance(await marketplace.getAddress());
    expect(contractBalance).to.equal(0n);

    // Vérifier que le vendeur a bien reçu 1 ETH
    const sellerBalanceAfter = await ethers.provider.getBalance(seller.address);
    expect(sellerBalanceAfter - sellerBalanceBefore).to.equal(PRODUCT_PRICE);

    // Vérifier le statut
    const product = await marketplace.products(1);
    expect(product.status).to.equal(2n); // Delivered
  });

  it("4. Refuse si un vendeur tente d'acheter son propre produit", async function () {
    await marketplace.connect(seller).listProduct(
      PRODUCT_NAME,
      PRODUCT_DESC,
      PRODUCT_PRICE,
      PRODUCT_IMG,
      PRODUCT_CAT
    );

    await expect(
      marketplace.connect(seller).buyProduct(1, { value: PRODUCT_PRICE })
    ).to.be.revertedWith("Le vendeur ne peut pas acheter son propre produit");
  });

  it("5. Refuse si le montant payé est incorrect", async function () {
    await marketplace.connect(seller).listProduct(
      PRODUCT_NAME,
      PRODUCT_DESC,
      PRODUCT_PRICE,
      PRODUCT_IMG,
      PRODUCT_CAT
    );

    await expect(
      marketplace.connect(buyer).buyProduct(1, { value: ethers.parseEther("0.5") })
    ).to.be.revertedWith("Le montant envoye doit correspondre exactement au prix");
  });

  it("6. Le Vendeur peut rembourser l'Acheteur en cas de litige", async function () {
    await marketplace.connect(seller).listProduct(
      PRODUCT_NAME,
      PRODUCT_DESC,
      PRODUCT_PRICE,
      PRODUCT_IMG,
      PRODUCT_CAT
    );

    await marketplace.connect(buyer).buyProduct(1, { value: PRODUCT_PRICE });

    const buyerBalanceBefore = await ethers.provider.getBalance(buyer.address);

    // Vendeur déclenche le remboursement
    const refundTx = await marketplace.connect(seller).refundBuyer(1);
    await refundTx.wait();

    const buyerBalanceAfter = await ethers.provider.getBalance(buyer.address);
    expect(buyerBalanceAfter - buyerBalanceBefore).to.equal(PRODUCT_PRICE);

    const product = await marketplace.products(1);
    expect(product.status).to.equal(3n); // Cancelled
  });
});
