"use client";

import { useEffect, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { PageContainer } from "@/components/ui/page-header";
import { createShopListing, getShopFeeBps } from "@/lib/actions/shop";
import { uploadShopImage } from "@/lib/actions/uploads";
import { createClient } from "@/lib/supabase/client";
import { toSizeOptions } from "@/lib/shop-sizes";
import { DetailsStep } from "./details-step";
import { StepBackButton, StepHeader } from "./form-parts";
import { ListedConfirmation } from "./listed-confirmation";
import { PaymentsBanner, type StripeStatus } from "./payments-banner";
import { PricingStep } from "./pricing-step";
import {
  INITIAL_FORM, LISTING_TYPES, MAX_PHOTO_BYTES, PRO_TIERS, isPricingSuggestion,
  type PricingSuggestion, type SelectedImage, type SellForm,
} from "./sell-config";
import { TypeStep } from "./type-step";

const PRICING_FAILED = "We couldn't get a pricing suggestion just now. You can still set your own price.";

export default function SellPage() {
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [createdItemId, setCreatedItemId] = useState<string | null>(null);
  const [images, setImages] = useState<SelectedImage[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [pricingSuggestion, setPricingSuggestion] = useState<PricingSuggestion | null>(null);

  const [userTier, setUserTier] = useState("free");
  const [stripeStatus, setStripeStatus] = useState<StripeStatus>("loading");
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);

      // Load tier
      const { data } = await supabase
        .from("nexgigs_subscriptions")
        .select("tier")
        .eq("user_id", user.id)
        .eq("status", "active")
        .limit(1)
        .single();
      if (data?.tier) setUserTier(data.tier);

      // Check Stripe Connect status
      try {
        const res = await fetch("/api/stripe/connect");
        const connectData = await res.json();
        setStripeStatus(connectData.status ?? "not_connected");
      } catch {
        setStripeStatus("not_connected");
      }
    }
    loadData();
  }, []);

  // The fee checkout charges, so "You get" below matches a real sale.
  const [feeBps, setFeeBps] = useState<number | null>(null);
  useEffect(() => {
    getShopFeeBps().then(setFeeBps).catch(() => setFeeBps(null));
  }, []);

  const isPro = PRO_TIERS.includes(userTier);

  const [form, setForm] = useState<SellForm>(INITIAL_FORM);
  const typeConfig = LISTING_TYPES.find((t) => t.key === form.listingType);

  function updateForm(updates: Partial<SellForm>) {
    setForm({ ...form, ...updates });
  }

  /** Each step starts at the top of the page, not wherever the last one was scrolled to. */
  function goToStep(next: number) {
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  async function handleConnect() {
    setConnectLoading(true);
    setConnectError(null);
    try {
      const res = await fetch("/api/stripe/connect", { method: "POST" });
      const data = await res.json();
      if (data.onboardingUrl) {
        window.location.href = data.onboardingUrl;
      } else if (data.status === "active") {
        setStripeStatus("active");
      } else {
        // The route answers with a plain sentence; anything else gets ours.
        setConnectError(typeof data.error === "string" && data.error ? data.error : "We couldn't start payment setup. Try again.");
      }
    } catch (err) {
      console.error("Payment setup failed", err);
      setConnectError("Payment setup failed. Try again.");
    }
    setConnectLoading(false);
  }

  function addImage(file: File) {
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("That image is over 10MB. Choose a smaller one.");
      return;
    }
    setPhotoError(null);
    setImages([...images, { file, preview: URL.createObjectURL(file) }]);
  }

  function removeImage(index: number) {
    URL.revokeObjectURL(images[index].preview);
    setImages(images.filter((_, idx) => idx !== index));
  }

  async function handleSuggestPricing() {
    setPricingLoading(true);
    setPricingError(null);
    try {
      const res = await fetch("/api/ai/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "pricing",
          title: form.title,
          description: form.description,
          category: form.category,
          listingType: form.listingType,
          sessionDuration: form.sessionDuration,
          sessionFormat: form.sessionFormat,
          recurringInterval: form.recurringInterval,
        }),
      });
      const data: unknown = res.ok ? await res.json() : null;
      // A refusal (limit reached, blocked wording) has no prices in it.
      if (isPricingSuggestion(data)) {
        setPricingSuggestion(data);
      } else {
        setPricingError(PRICING_FAILED);
      }
    } catch (err) {
      console.error("Pricing suggestion failed", err);
      setPricingError(PRICING_FAILED);
    }
    setPricingLoading(false);
  }

  async function handleSubmit() {
    setError(null);
    // Checked when leaving the details step too; this catches an edit since.
    const sizes = form.listingType === "product" && form.hasSizes ? toSizeOptions(form.sizes, form.madeToOrder) : null;
    if (sizes && !sizes.ok) {
      setError(sizes.error);
      return;
    }
    setSubmitting(true);

    // Upload images first
    const imageUrls: string[] = [];
    if (images.length > 0) {
      setUploadingImages(true);
      for (const img of images) {
        const formData = new FormData();
        formData.append("file", img.file);
        const uploadResult = await uploadShopImage(formData);
        if (uploadResult.imageUrl) {
          imageUrls.push(uploadResult.imageUrl);
        }
      }
      setUploadingImages(false);
    }

    const result = await createShopListing({
      imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
      title: form.title,
      description: form.description,
      category: form.category,
      listingType: form.listingType as "product" | "digital" | "service" | "experience" | "subscription",
      price: Number(form.price) || 0,
      priceBasic: form.priceBasic ? Number(form.priceBasic) : undefined,
      priceStandard: form.priceStandard ? Number(form.priceStandard) : undefined,
      pricePremium: form.pricePremium ? Number(form.pricePremium) : undefined,
      basicDescription: form.basicDescription || undefined,
      standardDescription: form.standardDescription || undefined,
      premiumDescription: form.premiumDescription || undefined,
      condition: form.condition,
      shippingType: form.shippingType,
      shippingPrice: form.shippingPrice ? Number(form.shippingPrice) : 0,
      meetupEnabled: form.meetupEnabled,
      localDeliveryEnabled: form.listingType === "product" && form.localDelivery,
      deliveryRadiusMiles: Number(form.deliveryRadius),
      deliveryFee: form.deliveryFee || "0",
      // Blank or made to order: stock isn't tracked.
      stockQuantity: form.madeToOrder || form.quantityAvailable.trim() === "" ? null : Number(form.quantityAvailable),
      sizes: sizes?.ok ? sizes.sizes : null,
      sessionDuration: form.sessionDuration ? Number(form.sessionDuration) : undefined,
      sessionFormat: form.sessionFormat,
      groupMaxSize: form.groupMaxSize ? Number(form.groupMaxSize) : undefined,
      recurringInterval: form.recurringInterval || undefined,
      refundPolicy: form.refundPolicy,
    });

    if (result.error) {
      setError(result.error);
      setSubmitting(false);
      return;
    }

    if (result.item?.id) setCreatedItemId(result.item.id as string);
    setSubmitted(true);
    setSubmitting(false);
  }

  async function handleShare() {
    setShareFailed(false);
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/shop/${createdItemId}`);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      setShareFailed(true);
    }
  }

  function handleListAnother() {
    setSubmitted(false);
    setStep(0);
    setCreatedItemId(null);
    setShareFailed(false);
    setForm({ ...form, title: "", description: "", price: "" });
  }

  const paymentsBanner = (className?: string) => (
    <PaymentsBanner
      status={stripeStatus}
      connecting={connectLoading}
      error={connectError}
      onConnect={handleConnect}
      className={className}
    />
  );

  if (submitted) {
    return (
      <PageContainer width="narrow" className="py-10 sm:py-16">
        <ListedConfirmation
          userId={userId}
          createdItemId={createdItemId}
          isProduct={form.listingType === "product"}
          shareCopied={shareCopied}
          shareFailed={shareFailed}
          onShare={handleShare}
          onListAnother={handleListAnother}
        >
          {stripeStatus !== "active" && stripeStatus !== "loading" && paymentsBanner()}
        </ListedConfirmation>
      </PageContainer>
    );
  }

  return (
    <PageContainer width="narrow">
      {step === 0 && <BackButton fallbackHref="/profile/me" />}
      {step === 1 && <StepBackButton label="Change listing type" onClick={() => goToStep(0)} />}
      {step === 2 && <StepBackButton label="Back to details" onClick={() => goToStep(1)} />}

      {step === 0 && (
        <StepHeader
          step={0}
          name="Listing type"
          title="What are you selling?"
          description="List a product, service, or experience for sale."
        />
      )}
      {step === 1 && typeConfig && (
        <StepHeader step={1} name="Details" title={`Describe your ${typeConfig.label.toLowerCase()}`} description={typeConfig.hint} />
      )}
      {step === 2 && typeConfig && (
        <StepHeader step={2} name="Pricing" title="Set your price" description="Set a price, review your listing, then publish." />
      )}

      {paymentsBanner("mb-8")}

      {step === 0 && (
        <TypeStep
          selected={form.listingType}
          onSelect={(key) => {
            updateForm({ listingType: key });
            goToStep(1);
          }}
        />
      )}

      {step === 1 && typeConfig && (
        <DetailsStep
          form={form}
          updateForm={updateForm}
          typeConfig={typeConfig}
          images={images}
          photoError={photoError}
          onAddImage={addImage}
          onRemoveImage={removeImage}
          onBack={() => goToStep(0)}
          onContinue={() => goToStep(2)}
        />
      )}

      {step === 2 && typeConfig && (
        <PricingStep
          form={form}
          updateForm={updateForm}
          typeConfig={typeConfig}
          isPro={isPro}
          feeBps={feeBps}
          pricingSuggestion={pricingSuggestion}
          pricingLoading={pricingLoading}
          pricingError={pricingError}
          onSuggestPricing={handleSuggestPricing}
          error={error}
          submitting={submitting}
          uploadingImages={uploadingImages}
          onBack={() => goToStep(1)}
          onSubmit={handleSubmit}
        />
      )}
    </PageContainer>
  );
}
