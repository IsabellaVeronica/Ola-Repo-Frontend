import React, { useState, useEffect, useRef } from 'react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { 
    Plus, Trash2, CheckCircle2, Package, Layers, 
    ArrowRight, ArrowLeft, Loader2, UploadCloud, 
    X, ImageIcon, SkipForward, LayoutPanelTop,
    AlertCircle, Save, FileSpreadsheet, Download,
    FileIcon, ChevronRight, AlertTriangle, Truck, Star
} from 'lucide-react';
import type { Product, Category, Brand, ProductImage } from '@/types';



const PREDEFINED_ATTRIBUTES = [
    "Talla",
    "Tamaño",
    "Color",
    "Material",
    "Peso",
    "Dimensiones",
    "Sabor",
    "Estilo",
    "Género"
];

import { FetchData, HttpError } from '@/services/fetch';
import { API_ENDPOINTS } from '@/services/api';
import { 
    Dialog, 
    DialogContent, 
    DialogHeader, 
    DialogTitle, 
    DialogFooter 
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

import {
    type SessionData,
    type QueueStore,
    getQueueStore,
    getActiveQueueSession,
    upsertQueueSession,
    updateQueueSession,
    setActiveQueueSession,
    removeQueueSession
} from './bulkQueueStorage';

interface BulkProductInput {
    nombre: string;
    descripcion: string;
}

export const BulkCreateProducts = ({ onImportSuccess }: { onImportSuccess?: () => void }) => {
    const [step, setStep] = useState<'input' | 'summary' | 'editor' | 'fin'>('input');
    const [loading, setLoading] = useState(false);

    // Inline Excel Uploader state
    const [file, setFile] = useState<File | null>(null);
    const [importErrors, setImportErrors] = useState<any[]>([]);
    const [generalError, setGeneralError] = useState<string | null>(null);
    const [importSummary, setImportSummary] = useState<any | null>(null);
    const [costPercentage, setCostPercentage] = useState<string>('');
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Toggle for manual quick load vs Excel loader
    const [useManualLoad, setUseManualLoad] = useState(false);

    
    // Step 1: Input state
    const [inputs, setInputs] = useState<BulkProductInput[]>([{ nombre: '', descripcion: '' }]);
    
    // Step 2 & 3: Session state
    const [sessions, setSessions] = useState<SessionData[]>([]);
    const [session, setSession] = useState<SessionData | null>(null);
    const [discardingSessionId, setDiscardingSessionId] = useState<string | null>(null);
    const [currentProductData, setCurrentProductData] = useState<any>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    const syncFromStore = (store: QueueStore, preferredSessionId?: string | null) => {
        setSessions(store.sessions);
        const targetId = preferredSessionId ?? store.activeSessionId;
        const active = store.sessions.find(s => s.sessionId === targetId) ?? store.sessions[0] ?? null;
        setSession(active);
        return active;
    };

    // Editor state
    const [selectedCategoria, setSelectedCategoria] = useState<string>("");
    const [selectedMarca, setSelectedMarca] = useState<string>("");
    const [variantes, setVariantes] = useState<any[]>([]);
    const [existingImages, setExistingImages] = useState<ProductImage[]>([]);
    const [selectedImages, setSelectedImages] = useState<File[]>([]);
    const [imagePreviews, setImagePreviews] = useState<string[]>([]);
    const [applyShippingToAll, setApplyShippingToAll] = useState<boolean>(false);
    
    // Quick Add Taxonomy State
    const [isCatDialogOpen, setIsCatDialogOpen] = useState(false);
    const [isBrandDialogOpen, setIsBrandDialogOpen] = useState(false);
    const [newCatName, setNewCatName] = useState("");
    const [newBrandName, setNewBrandName] = useState("");
    
    const [cargas, setCargas] = useState<any[]>([]);

    // Cost surcharge state for historical loads
    const [isCargaRecargoDialogOpen, setIsCargaRecargoDialogOpen] = useState(false);
    const [cargaRecargoPercentage, setCargaRecargoPercentage] = useState<string>('');
    const [selectedCargaForQueue, setSelectedCargaForQueue] = useState<any | null>(null);

    const fetchCargas = async () => {
        try {
            const data = await FetchData<any[]>(API_ENDPOINTS.INVENTORY.CARGAS, 'GET');
            setCargas(data || []);
        } catch (e) {
            console.error("Failed to load historical import batches", e);
        }
    };

    useEffect(() => {
        fetchCargas();
    }, [step]);

    const handleEditCargaInQueue = (carga: any) => {
        if (!carga.productos_activos || carga.productos_activos.length === 0) {
            alert("No hay productos activos en esta carga para editar.");
            return;
        }

        setSelectedCargaForQueue(carga);
        setCargaRecargoPercentage('');
        setIsCargaRecargoDialogOpen(true);
    };

    const handleConfirmCargaQueue = async () => {
        if (!selectedCargaForQueue) return;

        const pctStr = cargaRecargoPercentage.trim();
        if (pctStr !== "") {
            const pct = parseFloat(pctStr);
            if (isNaN(pct) || pct < 0) {
                alert("Porcentaje inválido. Debe ser un número mayor o igual a 0.");
                return;
            }
        }

        const isExcel = selectedCargaForQueue.tipo === 'Excel';
        const sessionData: SessionData = {
            sessionId: selectedCargaForQueue.session_id,
            productosIds: selectedCargaForQueue.productos_activos,
            indiceActual: 0,
            productosCargados: [],
            createdAt: selectedCargaForQueue.fecha,
            cost_percentage: pctStr || undefined,
            label: isExcel ? (selectedCargaForQueue.archivo || 'Importación Excel') : 'Carga Manual',
            sourceType: 'history',
            totalInitialCount: selectedCargaForQueue.productos_activos.length
        };

        syncFromStore(upsertQueueSession(sessionData, true), sessionData.sessionId);
        
        setIsCargaRecargoDialogOpen(false);
        setSelectedCargaForQueue(null);
        setCargaRecargoPercentage('');

        await loadProductForEditor(0, false, sessionData);
        setStep('editor');
    };
    
    // Alias para el usuario
    const agregarFila = () => setInputs([...inputs, { nombre: '', descripcion: '' }]);

    // Navigation logic
    useEffect(() => {
        const handleEnterNavigation = (e: KeyboardEvent) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
                const target = e.target;
                
                // BULK INPUT STEP
                if (target.classList.contains('nombre') || target.classList.contains('descripcion')) {
                    e.preventDefault();
                    const row = target.closest('.bulk-row');
                    if (!row) return;

                    if (target.classList.contains('nombre')) {
                        const next = row.querySelector('.descripcion') as HTMLInputElement;
                        next?.focus();
                    } else if (target.classList.contains('descripcion')) {
                        const rows = document.querySelectorAll('.bulk-row');
                        const currentIndex = Array.from(rows).indexOf(row);
                        
                        if (currentIndex === rows.length - 1) {
                            agregarFila();
                            setTimeout(() => {
                                const newRow = document.querySelector('.bulk-row:last-child');
                                const nextNombre = newRow?.querySelector('.nombre') as HTMLInputElement;
                                nextNombre?.focus();
                            }, 50);
                        } else {
                            const nextRow = rows[currentIndex + 1];
                            const nextNombre = nextRow.querySelector('.nombre') as HTMLInputElement;
                            nextNombre?.focus();
                        }
                    }
                }

                // QUEUE EDITOR STEP
                const editClasses = ['precio-lista', 'codigo-barras', 'stock-inicial'];
                const currentClass = editClasses.find(c => target.classList.contains(c));
                
                if (currentClass) {
                    e.preventDefault();
                    const card = target.closest('.variant-card');
                    if (!card) return;

                    if (currentClass === 'precio-lista') {
                        (card.querySelector('.codigo-barras') as HTMLInputElement)?.focus();
                    } else if (currentClass === 'codigo-barras') {
                        (card.querySelector('.stock-inicial') as HTMLInputElement)?.focus();
                    } else if (currentClass === 'stock-inicial') {
                        const cards = document.querySelectorAll('.variant-card');
                        const currentIndex = Array.from(cards).indexOf(card);
                        
                        if (currentIndex < cards.length - 1) {
                            const nextCard = cards[currentIndex + 1];
                            (nextCard.querySelector('.precio-lista') as HTMLInputElement)?.focus();
                        } else {
                            (document.getElementById('btn-guardar-sig') as HTMLButtonElement)?.focus();
                        }
                    }
                }
            }
        };

        document.addEventListener('keydown', handleEnterNavigation);
        return () => document.removeEventListener('keydown', handleEnterNavigation);
    }, [inputs, step]); 
    
    // New variant form
    const [showNewVariantForm, setShowNewVariantForm] = useState(false);
    const [newVariant, setNewVariant] = useState({
        nombre: '',
        precio: '',
        costo: '',
        envioPorcentaje: '',
        atributos: [] as { key: string; value: string }[],
        stock: '0',
        barcode: ''
    });

    useEffect(() => {
        const store = getQueueStore();
        const active = syncFromStore(store);
        if (active?.autoStart) {
            const cleanedData: SessionData = { ...active };
            delete cleanedData.autoStart;
            syncFromStore(updateQueueSession(cleanedData), cleanedData.sessionId);
            setStep('editor');
            setTimeout(() => {
                loadProductForEditor(cleanedData.indiceActual, false, cleanedData);
            }, 100);
        }
    }, []);

    const addRow = agregarFila;
    const removeRow = (index: number) => {
        if (inputs.length > 1) {
            setInputs(inputs.filter((_, i) => i !== index));
        }
    };

    const handleInputChange = (index: number, field: keyof BulkProductInput, value: string) => {
        const newInputs = [...inputs];
        newInputs[index][field] = value;
        setInputs(newInputs);
    };

    const computeOfficialCost = (baseCost: any, shippingPct: any): number | null => {
        if (baseCost === '' || baseCost === null || baseCost === undefined) return null;
        const base = parseFloat(String(baseCost));
        if (isNaN(base)) return null;
        const pct = parseFloat(String(shippingPct ?? ''));
        if (!isNaN(pct) && pct > 0) {
            return Number((base * (1 + pct / 100)).toFixed(2));
        }
        return Number(base.toFixed(2));
    };

    const syncSessionShippingPercentage = (pctStr: string | undefined) => {
        const currentSession = getLatestSession();
        if (!currentSession) return;
        const cleaned = pctStr && pctStr.trim() !== '' ? pctStr.trim() : undefined;
        const updatedSession: SessionData = {
            ...currentSession,
            cost_percentage: cleaned
        };
        syncFromStore(updateQueueSession(updatedSession), updatedSession.sessionId);
    };

    const handleVariantFieldChange = (index: number, field: string, value: string) => {
        const newVariants = [...variantes];
        if (field === 'costo_base') {
            newVariants[index].costo_base = value;
            newVariants[index].costo = computeOfficialCost(value, newVariants[index].envio_porcentaje);
        } else if (field === 'envio_porcentaje') {
            if (applyShippingToAll) {
                newVariants.forEach((v) => {
                    v.envio_porcentaje = value;
                    v.costo = computeOfficialCost(v.costo_base, value);
                });
                syncSessionShippingPercentage(value);
            } else {
                newVariants[index].envio_porcentaje = value;
                newVariants[index].costo = computeOfficialCost(newVariants[index].costo_base, value);
            }
        } else if (field === 'precio_lista' || field === 'stock_inicial' || field === 'costo') {
            newVariants[index][field] = value === '' ? '' : parseFloat(value);
        } else {
            newVariants[index][field] = value;
        }
        setVariantes(newVariants);
    };

    const handleToggleApplyShippingToAll = (checked: boolean, sourceVariantIndex: number) => {
        setApplyShippingToAll(checked);
        if (checked) {
            const pctStr = String(variantes[sourceVariantIndex]?.envio_porcentaje ?? '').trim();
            const newVariants = variantes.map((v) => ({
                ...v,
                envio_porcentaje: pctStr,
                costo: computeOfficialCost(v.costo_base, pctStr)
            }));
            setVariantes(newVariants);
            syncSessionShippingPercentage(pctStr);
        } else {
            syncSessionShippingPercentage(undefined);
        }
    };

    const handleAttributeChange = (variantIdx: number, attrIdx: number, field: 'key' | 'value', value: string) => {
        const newVariants = [...variantes];
        if (!newVariants[variantIdx].atributos) newVariants[variantIdx].atributos = [];
        newVariants[variantIdx].atributos[attrIdx][field] = value;
        setVariantes(newVariants);
    };

    const addAttribute = (variantIdx: number) => {
        const newVariants = [...variantes];
        if (!newVariants[variantIdx].atributos) newVariants[variantIdx].atributos = [];
        newVariants[variantIdx].atributos.push({ key: '', value: '' });
        setVariantes(newVariants);
    };

    const removeAttribute = (variantIdx: number, attrIdx: number) => {
        const newVariants = [...variantes];
        newVariants[variantIdx].atributos = newVariants[variantIdx].atributos.filter((_: any, i: number) => i !== attrIdx);
        setVariantes(newVariants);
    };

    const handleBulkCreate = async () => {
        const validProducts = inputs.filter(i => i.nombre.trim() !== "");
        if (validProducts.length === 0) return;

        setLoading(true);
        try {
            const data = await FetchData<any>(API_ENDPOINTS.INVENTORY.BULK_CREATE, 'POST', {
                body: { productos: validProducts }
            });

            const sessionData: SessionData = {
                sessionId: data.session_id,
                productosIds: data.productos.map((p: any) => p.id_producto),
                indiceActual: 0,
                productosCargados: data.productos,
                createdAt: new Date().toISOString(),
                label: `Carga Manual (${data.productos.length})`,
                sourceType: 'manual',
                totalInitialCount: data.productos.length
            };

            syncFromStore(upsertQueueSession(sessionData, true), sessionData.sessionId);
            setStep('summary');
        } catch (e: any) {
            alert(e.message || "Error al crear productos");
        } finally {
            setLoading(false);
        }
    };

    const getLatestSession = (preferredId?: string | null): SessionData | null => {
        return getActiveQueueSession(preferredId ?? session?.sessionId);
    };

    const startQueueEditor = async (targetSessionId?: string) => {
        let currentSession: SessionData | null = null;
        if (targetSessionId) {
            const store = setActiveQueueSession(targetSessionId);
            currentSession = syncFromStore(store, targetSessionId);
        } else {
            currentSession = getLatestSession();
        }
        if (!currentSession) return;
        setStep('editor');
        await loadProductForEditor(currentSession.indiceActual || 0, false, currentSession);
    };

    const loadProductForEditor = async (
        index: number,
        preserveLocalSelection: boolean = false,
        targetSession?: SessionData
    ) => {
        const currentSession = targetSession ?? getLatestSession();
        if (!currentSession || currentSession.productosIds.length === 0) return;
        const safeIndex = Math.max(0, Math.min(index, currentSession.productosIds.length - 1));
        setLoading(true);
        setLoadError(null);
        setSelectedImages([]);
        setImagePreviews([]);
        setExistingImages([]);
        setShowNewVariantForm(false);

        try {
            const id = currentSession.productosIds[safeIndex];
            const [data, imgRes] = await Promise.all([
                FetchData<any>(API_ENDPOINTS.INVENTORY.SETUP_PRODUCT(id), 'GET'),
                FetchData<any>(API_ENDPOINTS.PRODUCTS.IMAGES(id), 'GET').catch(() => ({ data: [] }))
            ]);
            
            setCurrentProductData(data);
            const rawImages: ProductImage[] = Array.isArray(imgRes)
                ? imgRes
                : (imgRes?.data || data?.imagenes || []);
            setExistingImages(rawImages.filter((img: ProductImage) => img && img.activo !== false));
            
            // Solo sobrescribir si no se indica preservar la selección local
            if (!preserveLocalSelection) {
                setSelectedCategoria(String(data.producto.id_categoria || ""));
                setSelectedMarca(String(data.producto.id_marca || ""));
            }
            
            const savedIds = currentSession.savedProductIds || [];
            const isAlreadySaved = savedIds.includes(id);
            const activeSessionPct = (!isAlreadySaved && currentSession.cost_percentage)
                ? String(currentSession.cost_percentage)
                : '';
            setApplyShippingToAll(Boolean(currentSession.cost_percentage));

            const variantsWithAttrs = (data.variantes || []).map((v: any) => {
                const baseCost = (v.costo === null || v.costo === undefined) ? '' : v.costo;
                const officialCost = computeOfficialCost(baseCost, activeSessionPct);
                return {
                    ...v,
                    costo_base: baseCost,
                    envio_porcentaje: activeSessionPct,
                    costo: officialCost,
                    stock_inicial: v.stock_actual || 0,
                    atributos: v.atributos_json ? Object.entries(v.atributos_json).map(([key, value]) => ({ key, value })) : []
                };
            });
            
            setVariantes(variantsWithAttrs);
            
            const newSession = { ...currentSession, indiceActual: safeIndex };
            syncFromStore(updateQueueSession(newSession), newSession.sessionId);
        } catch (e: any) {
            setLoadError(e.message || "Error al cargar producto");
        } finally {
            setLoading(false);
        }
    };

    const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            const files = Array.from(e.target.files);
            setSelectedImages(prev => [...prev, ...files]);
            
            files.forEach(file => {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    if (ev.target?.result) {
                        setImagePreviews(prev => [...prev, ev.target!.result as string]);
                    }
                };
                reader.readAsDataURL(file);
            });
        }
    };

    const removeImage = (index: number) => {
        setSelectedImages(prev => prev.filter((_, i) => i !== index));
        setImagePreviews(prev => prev.filter((_, i) => i !== index));
    };

    const handleDeleteExistingImage = async (imgId: number) => {
        const productId = currentProductData?.producto?.id_producto ?? session?.productosIds[session.indiceActual];
        if (!productId) return;
        if (!confirm("¿Eliminar esta imagen del producto?")) return;
        try {
            await FetchData(API_ENDPOINTS.IMAGES.ITEM(productId, imgId), 'DELETE');
            setExistingImages(prev => prev.filter(img => img.id_imagen_producto !== imgId));
        } catch (e: any) {
            alert("No se pudo eliminar la imagen: " + (e.message || e));
        }
    };

    const saveCurrentProduct = async () => {
        const currentSession = getLatestSession();
        if (!currentSession || !currentProductData) return false;
        
        if (!selectedCategoria || !selectedMarca) {
            alert("Selecciona categoría y marca");
            return false;
        }

        setLoading(true);
        try {
            const id = currentSession.productosIds[currentSession.indiceActual];
            
            await FetchData(API_ENDPOINTS.INVENTORY.UPDATE_SETUP(id), 'PUT', {
                body: {
                    id_categoria: parseInt(selectedCategoria),
                    id_marca: parseInt(selectedMarca)
                }
            });

            if (selectedImages.length > 0) {
                for (const file of selectedImages) {
                    // 1. Obtener firma
                    const sigRes = await fetch(`/api/products/${id}/images/signature`, { method: 'POST' });
                    if (!sigRes.ok) throw new Error('No se pudo obtener la firma de subida');
                    const { signature, timestamp, folder, public_id, cloud_name, api_key } = await sigRes.json();

                    // 2. Subir a Cloudinary
                    const cloudData = new FormData();
                    cloudData.append('file', file);
                    cloudData.append('signature', signature);
                    cloudData.append('timestamp', timestamp);
                    cloudData.append('folder', folder);
                    cloudData.append('public_id', public_id);
                    cloudData.append('api_key', api_key);

                    const cloudinaryRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud_name}/image/upload`, {
                        method: 'POST',
                        body: cloudData
                    });
                    if (!cloudinaryRes.ok) throw new Error('Error al subir la imagen a Cloudinary');
                    const uploadedImage = await cloudinaryRes.json();

                    // 3. Registrar en backend
                    const registerRes = await fetch(`/api/products/${id}/images/register`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url: uploadedImage.secure_url })
                    });
                    if (!registerRes.ok) throw new Error('Error al registrar la imagen');
                }
            }

            const variantPromises = variantes.map(async (v) => {
                const officialCost = computeOfficialCost(v.costo_base, v.envio_porcentaje);
                // 1. Actualizar información básica
                await FetchData(API_ENDPOINTS.VARIANTS.ITEM(v.id_variante_producto), 'PATCH', {
                    body: {
                        precio_lista: (v.precio_lista === '' || v.precio_lista === null || v.precio_lista === undefined) ? null : (parseFloat(v.precio_lista) || 0),
                        costo: officialCost,
                        codigo_barras: v.codigo_barras,
                        atributos_json: (v.atributos || []).reduce((acc: any, curr: any) => {
                            if (curr.key) acc[curr.key] = curr.value;
                            return acc;
                        }, { Tipo: v.nombre_tipo || 'Variante' })
                    }
                });

                // 2. Registrar movimiento de stock si hay cambios
                const currentStock = v.stock_actual || 0;
                const targetStock = parseInt(v.stock_inicial) || 0;
                const diff = targetStock - currentStock;
                
                if (diff !== 0) {
                    await FetchData(API_ENDPOINTS.INVENTORY.MOVEMENTS, 'POST', {
                        body: {
                            id_variante_producto: v.id_variante_producto,
                            tipo: diff > 0 ? 'entrada' : 'salida',
                            cantidad: Math.abs(diff),
                            motivo: 'Ajuste inicial desde Carga Masiva'
                        }
                    });
                }
            });
            await Promise.all(variantPromises);
            
            // Eliminar el producto guardado de la cola activa
            const updatedIds = currentSession.productosIds.filter((prodId: number) => prodId !== id);
            const savedIds = currentSession.savedProductIds || [];
            const newSavedIds = savedIds.includes(id) ? savedIds : [...savedIds, id];

            if (updatedIds.length > 0) {
                let newIndex = currentSession.indiceActual;
                if (newIndex >= updatedIds.length) {
                    newIndex = updatedIds.length - 1;
                }
                const updatedSession = {
                    ...currentSession,
                    productosIds: updatedIds,
                    indiceActual: newIndex,
                    savedProductIds: newSavedIds
                };
                syncFromStore(updateQueueSession(updatedSession), updatedSession.sessionId);
            } else {
                syncFromStore(removeQueueSession(currentSession.sessionId));
            }

            return true;
        } catch (e: any) {
            alert("Error al guardar: " + e.message);
            return false;
        } finally {
            setLoading(false);
        }
    };

    const nextProduct = async () => {
        const activeSessionId = session?.sessionId;
        const ok = await saveCurrentProduct();
        if (!ok) return;

        const store = getQueueStore();
        const stillInQueue = activeSessionId
            ? store.sessions.find(s => s.sessionId === activeSessionId)
            : null;
        if (stillInQueue && stillInQueue.productosIds.length > 0) {
            await loadProductForEditor(stillInQueue.indiceActual, false, stillInQueue);
        } else {
            setStep('fin');
        }
    };

    const prevProduct = async () => {
        const currentSession = getLatestSession();
        if (currentSession && currentSession.indiceActual > 0) {
            await loadProductForEditor(currentSession.indiceActual - 1, false, currentSession);
        }
    };

    const skipProduct = async () => {
        const currentSession = getLatestSession();
        if (currentSession && currentSession.indiceActual + 1 < currentSession.productosIds.length) {
            await loadProductForEditor(currentSession.indiceActual + 1, false, currentSession);
        } else {
            if (currentSession) {
                syncFromStore(removeQueueSession(currentSession.sessionId));
            }
            setStep('fin');
        }
    };

    const createNewVariant = async () => {
        if (!session || !newVariant.nombre) {
            alert("Nombre es obligatorio");
            return;
        }

        setLoading(true);
        try {
            const id = session.productosIds[session.indiceActual];
            const officialCost = computeOfficialCost(newVariant.costo, newVariant.envioPorcentaje);
            await FetchData(API_ENDPOINTS.INVENTORY.ADD_VARIANT(id), 'POST', {
                body: {
                    nombre_variante: newVariant.nombre || 'Nueva Variante',
                    precio_lista: newVariant.precio === '' ? null : (parseFloat(newVariant.precio) || 0),
                    costo: officialCost,
                    codigo_barras: newVariant.barcode,
                    atributos: newVariant.atributos.reduce((acc: any, curr: any) => {
                        if (curr.key) acc[curr.key] = curr.value;
                        return acc;
                    }, { Tipo: newVariant.nombre || 'Variante' }),
                    stock_inicial: parseInt(newVariant.stock)
                }
            });

            await loadProductForEditor(session.indiceActual);
            setNewVariant({
                nombre: '',
                precio: '',
                costo: '',
                envioPorcentaje: session?.cost_percentage || '',
                atributos: [],
                stock: '0',
                barcode: ''
            });
            setShowNewVariantForm(false);
        } catch (e: any) {
            alert("Error: " + e.message);
        } finally {
            setLoading(false);
        }
    };

    const handleQuickCreateCategory = async () => {
        if (!newCatName) return;
        setLoading(true);
        try {
            const resp = await FetchData<any>(API_ENDPOINTS.CATALOG.CATEGORIES, 'POST', { body: { nombre: newCatName } });
            setNewCatName("");
            setIsCatDialogOpen(false);
            if (session) {
                await loadProductForEditor(session.indiceActual, true);
                if (resp && resp.id_categoria) {
                    setSelectedCategoria(String(resp.id_categoria));
                }
            }
        } catch (e: any) {
            alert("Error al crear categoría: " + e.message);
        } finally {
            setLoading(false);
        }
    };

    const handleQuickCreateBrand = async () => {
        if (!newBrandName) return;
        setLoading(true);
        try {
            const resp = await FetchData<any>(API_ENDPOINTS.CATALOG.BRANDS, 'POST', { body: { nombre: newBrandName } });
            setNewBrandName("");
            setIsBrandDialogOpen(false);
            if (session) {
                await loadProductForEditor(session.indiceActual, true);
                if (resp && resp.id_marca) {
                    setSelectedMarca(String(resp.id_marca));
                }
            }
        } catch (e: any) {
            alert("Error al crear marca: " + e.message);
        } finally {
            setLoading(false);
        }
    };

    const handleDownloadTemplate = async () => {
        try {
            const blob = await FetchData<Blob>(API_ENDPOINTS.INVENTORY.IMPORT_TEMPLATE, 'GET', {
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'plantilla_inventario.xlsx';
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
        } catch (err) {
            console.error('Failed to download template', err);
            setGeneralError('No se pudo descargar la plantilla.');
        }
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFile = e.target.files?.[0];
        if (selectedFile) {
            const name = selectedFile.name.toLowerCase();
            if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
                setGeneralError('Formatos soportados: .xlsx, .xls, .csv');
                return;
            }
            setFile(selectedFile);
            setGeneralError(null);
            setImportSummary(null);
            setImportErrors([]);
        }
    };

    const handleImport = async () => {
        if (!file) return;

        setLoading(true);
        setImportSummary(null);
        setImportErrors([]);
        setGeneralError(null);

        try {
            const formData = new FormData();
            formData.append('file', file);
            if (costPercentage) {
                formData.append('cost_percentage', costPercentage);
            }

            const response = await FetchData<any>(API_ENDPOINTS.INVENTORY.IMPORT_EXCEL, 'POST', {
                body: formData
            });

            if (response.session_id && response.productos_ids && response.productos_ids.length > 0) {
                const sessionData: SessionData = {
                    sessionId: response.session_id,
                    productosIds: response.productos_ids,
                    indiceActual: 0,
                    productosCargados: response.productos_cargados || [],
                    createdAt: new Date().toISOString(),
                    label: file.name,
                    sourceType: 'excel',
                    totalInitialCount: response.productos_ids.length
                };
                syncFromStore(upsertQueueSession(sessionData, true), sessionData.sessionId);
                
                await loadProductForEditor(0, false, sessionData);
                setStep('editor');
                setCostPercentage('');
                setFile(null);
                if (onImportSuccess) onImportSuccess();
            } else {
                setImportSummary(response.summary);
                setFile(null);
                setCostPercentage('');
                if (onImportSuccess) onImportSuccess();
            }
        } catch (err: any) {
            if (err instanceof HttpError) {
                if (err.status === 400 && err.data?.errors) {
                    setImportErrors(err.data.errors);
                } else {
                    setGeneralError(err.message || 'Ocurrió un error inesperado al procesar.');
                }
            } else {
                setGeneralError('Error de conexión con el servidor.');
            }
        } finally {
            setLoading(false);
        }
    };

    const handleDiscardQueue = async (targetSession?: SessionData) => {
        const target = targetSession ?? session;
        if (!target) return;
        
        if (target.isGeneralEdit) {
            if (!confirm("¿Estás seguro que deseas cancelar esta edición en cola? Los cambios guardados se mantendrán, pero los productos restantes saldrán de la cola.")) {
                return;
            }
            const nextStore = removeQueueSession(target.sessionId);
            syncFromStore(nextStore);
            if (step === 'editor' && target.sessionId === session?.sessionId) {
                setStep('input');
            }
            return;
        }

        if (!confirm("¿Estás seguro que deseas descartar esta carga? Los productos creados en esta sesión serán eliminados permanentemente y no se ingresarán al catálogo.")) {
            return;
        }

        setDiscardingSessionId(target.sessionId);
        setLoading(true);
        try {
            const deletePromises = target.productosIds.map(id => 
                FetchData(API_ENDPOINTS.PRODUCTS.DELETE(id), 'DELETE')
            );
            await Promise.all(deletePromises);
            
            const nextStore = removeQueueSession(target.sessionId);
            syncFromStore(nextStore);
            await fetchCargas();
            if (step === 'editor' && target.sessionId === session?.sessionId) {
                setStep('input');
            }
        } catch (e: any) {
            alert("Error al descartar la carga: " + (e.message || e));
        } finally {
            setDiscardingSessionId(null);
            setLoading(false);
        }
    };

    const getSessionTypeBadge = (s: SessionData) => {
        if (s.isGeneralEdit || s.sourceType === 'edit') {
            return { label: 'Edición en Cola', cls: 'bg-primary/10 text-primary' };
        }
        if (s.sourceType === 'manual') {
            return { label: 'Manual', cls: 'bg-blue-500/10 text-blue-600' };
        }
        if (s.sourceType === 'history') {
            return { label: 'Historial', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' };
        }
        return { label: 'Excel', cls: 'bg-emerald-500/10 text-emerald-600' };
    };

    const renderStepContent = () => {
        if (step === 'input') {
            return (
                <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-300">
                    {/* CASE 1: Active Queue Sessions banner at the top (non-blocking, supports multiple queues) */}
                    {sessions.length > 0 && (
                        <div className="bg-card p-6 rounded-2xl border border-amber-500/20 shadow-md space-y-4 bg-gradient-to-r from-card to-amber-500/5">
                            <div className="flex items-start gap-3">
                                <div className="p-2 bg-amber-500/10 text-amber-600 rounded-xl mt-0.5 shrink-0">
                                    <AlertTriangle className="h-5 w-5" />
                                </div>
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="font-bold text-foreground">
                                            {sessions.length === 1
                                                ? 'Carga Pendiente Detectada'
                                                : `Cargas Pendientes Detectadas (${sessions.length})`}
                                        </h3>
                                        <Badge variant="secondary" className="text-[10px] font-bold">
                                            {sessions.reduce((acc, s) => acc + s.productosIds.length, 0)} productos en total
                                        </Badge>
                                    </div>
                                    <p className="text-xs text-muted-foreground leading-relaxed font-medium">
                                        {sessions.length === 1
                                            ? 'Tienes una sesión pendiente en cola. Puedes retomarla, descartarla o iniciar otra carga nueva sin perder esta.'
                                            : 'Tienes varias sesiones activas a la vez. Puedes continuar cualquiera, pausarlas o iniciar nuevas cargas sin descartar las anteriores.'}
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-2.5">
                                {sessions.map((s) => {
                                    const typeBadge = getSessionTypeBadge(s);
                                    const isCurrent = session?.sessionId === s.sessionId;
                                    const isDiscardingThis = discardingSessionId === s.sessionId;
                                    const sessionDate = new Date(s.createdAt).toLocaleString('es-ES', {
                                        day: '2-digit',
                                        month: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit'
                                    });

                                    return (
                                        <div
                                            key={s.sessionId}
                                            className={`p-3.5 rounded-xl border bg-background/80 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 transition-colors ${
                                                isCurrent && sessions.length > 1 ? 'border-amber-500/40 shadow-sm' : 'border-border/60'
                                            }`}
                                        >
                                            <div className="space-y-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${typeBadge.cls}`}>
                                                        {typeBadge.label}
                                                    </span>
                                                    <span className="text-sm font-bold text-foreground truncate max-w-[260px]" title={s.label || s.sessionId}>
                                                        {s.label || (s.isGeneralEdit ? 'Edición en Cola' : 'Carga Masiva')}
                                                    </span>
                                                    {s.cost_percentage && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground">
                                                            +{s.cost_percentage}% recargo
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-muted-foreground font-medium">
                                                    {s.productosIds.length} {s.productosIds.length === 1 ? 'producto pendiente' : 'productos pendientes'}
                                                    {s.indiceActual > 0 ? ` • en el #${s.indiceActual + 1}` : ''}
                                                    {' • '}
                                                    {sessionDate}
                                                </p>
                                            </div>
                                            <div className="flex gap-2 w-full md:w-auto shrink-0">
                                                <Button 
                                                    variant="outline" 
                                                    onClick={() => handleDiscardQueue(s)} 
                                                    className="flex-1 md:flex-none text-destructive hover:bg-destructive/10 border-destructive/20 text-xs font-semibold h-9 px-3"
                                                    disabled={loading}
                                                >
                                                    {isDiscardingThis ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                                                    Descartar
                                                </Button>
                                                <Button 
                                                    onClick={() => startQueueEditor(s.sessionId)} 
                                                    className="flex-1 md:flex-none gap-1.5 text-xs font-bold h-9 px-4"
                                                    disabled={loading}
                                                >
                                                    Continuar Edición
                                                    <ArrowRight className="h-3.5 w-3.5" />
                                                </Button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* CASE 2: Excel Import completed successfully, display summary */}
                    {importSummary ? (
                        <div className="max-w-2xl mx-auto p-12 text-center space-y-8 bg-card rounded-2xl border shadow-lg animate-in zoom-in-95">
                            <div className="flex justify-center">
                                <div className="w-16 h-16 rounded-full bg-green-500/10 flex items-center justify-center text-green-500">
                                    <CheckCircle2 className="h-8 w-8 text-green-500" />
                                </div>
                            </div>
                            
                            <div className="space-y-2">
                                <h2 className="text-2xl font-black">¡Importación Exitosa!</h2>
                                <p className="text-muted-foreground text-sm">Los productos y variantes se cargaron correctamente en el sistema.</p>
                            </div>

                            <div className="grid grid-cols-3 gap-4">
                                <div className="p-4 bg-muted/40 rounded-xl text-center border">
                                    <p className="text-xs text-muted-foreground font-semibold uppercase tracking-tighter">Procesadas</p>
                                    <p className="text-xl font-black">{importSummary.filas_procesadas}</p>
                                </div>
                                <div className="p-4 bg-muted/40 rounded-xl text-center border">
                                    <p className="text-xs text-muted-foreground font-semibold uppercase tracking-tighter">Variantes</p>
                                    <p className="text-xl font-black text-primary">{importSummary.variantes_creadas}</p>
                                </div>
                                <div className="p-4 bg-muted/40 rounded-xl text-center border">
                                    <p className="text-xs text-muted-foreground font-semibold uppercase tracking-tighter">Unidades</p>
                                    <p className="text-xl font-black text-emerald-600">{importSummary.unidades_stock_inicial}</p>
                                </div>
                            </div>

                            <div className="flex gap-4 pt-2">
                                <Button variant="outline" className="flex-1" onClick={() => setImportSummary(null)}>
                                    Cargar otro archivo
                                </Button>
                                <Button className="flex-1 font-bold text-base h-11" onClick={onImportSuccess}>
                                    Ver en Inventario
                                </Button>
                            </div>
                        </div>
                    ) : useManualLoad ? (
                        /* CASE 3: Quick Manual Load Form (Toggleable) */
                        <div className="space-y-6 animate-in fade-in duration-200">
                            <div className="flex justify-between items-center bg-card p-4 rounded-xl border">
                                <span className="text-sm font-medium text-muted-foreground">Estás en modo de carga manual rápida</span>
                                <Button variant="ghost" size="sm" onClick={() => setUseManualLoad(false)} className="gap-2 font-bold text-primary hover:bg-primary/10">
                                    <ArrowLeft className="h-4 w-4" /> Volver a Carga Jerárquica
                                </Button>
                            </div>

                            <div className="p-6 space-y-8 bg-card rounded-2xl border shadow-sm">
                                <div className="space-y-2">
                                    <h2 className="text-2xl font-bold tracking-tight">Carga Rápida Manual</h2>
                                    <p className="text-muted-foreground">Ingresa los nombres y descripciones. Completaremos los detalles de cada uno en la cola de edición.</p>
                                </div>

                                <div className="space-y-4">
                                    {inputs.map((input, idx) => (
                                        <div key={idx} className="flex gap-4 items-start group">
                                            <div className="flex-none pt-2">
                                                <span className="flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary text-xs font-bold">
                                                    {idx + 1}
                                                </span>
                                            </div>
                                            <div className="flex-1 space-y-3 bulk-row">
                                                <Input 
                                                    placeholder="Nombre del producto (obligatorio)" 
                                                    value={input.nombre}
                                                    onChange={(e) => handleInputChange(idx, 'nombre', e.target.value)}
                                                    className="font-semibold nombre"
                                                />
                                                <Input 
                                                    placeholder="Descripción corta (opcional)" 
                                                    value={input.descripcion}
                                                    onChange={(e) => handleInputChange(idx, 'descripcion', e.target.value)}
                                                    className="text-sm descripcion"
                                                />
                                            </div>
                                            <Button 
                                                variant="ghost" 
                                                size="icon" 
                                                className="text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                                                onClick={() => removeRow(idx)}
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>

                                <div className="flex flex-col sm:flex-row gap-4 pt-4">
                                    <Button variant="outline" onClick={addRow} className="flex-1 gap-2 border-dashed">
                                        <Plus className="h-4 w-4" /> Agregar otro producto
                                    </Button>
                                    <div className="flex gap-2 flex-1">
                                        <Button variant="ghost" className="flex-1" onClick={() => setInputs([{ nombre: '', descripcion: '' }])}>
                                            Limpiar
                                        </Button>
                                        <Button className="flex-1 gap-2 font-bold" onClick={handleBulkCreate} disabled={loading}>
                                            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                            Iniciar Carga
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ) : (
                        /* CASE 4: Custom Hierarchical Excel Uploader (Main Screen) */
                        <div className="space-y-6 animate-in fade-in duration-300">
                            <div className="bg-card p-10 rounded-3xl border shadow-lg flex flex-col items-center text-center space-y-8 max-w-2xl mx-auto">
                                {/* Theme-consistent circular icon container using secondary color */}
                                <div className="w-16 h-16 rounded-full bg-secondary/15 flex items-center justify-center text-secondary">
                                    <FileSpreadsheet className="h-8 w-8 text-secondary" />
                                </div>

                                {/* Title & Subtitle */}
                                <div className="space-y-3">
                                    <h2 className="text-3xl font-extrabold tracking-tight text-foreground">Carga Masiva Jerárquica</h2>
                                    <p className="text-muted-foreground text-sm max-w-md mx-auto leading-relaxed">
                                        Sube tu inventario para procesar jerarquías. Si dejas la celda de nombre vacía, el sistema asumirá que es otra variante del producto anterior.
                                    </p>
                                </div>

                                {/* Template Download Button */}
                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    onClick={handleDownloadTemplate} 
                                    className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 border-emerald-500/30 hover:bg-emerald-50/50 gap-2 font-medium rounded-xl h-9"
                                >
                                    <Download className="h-4 w-4" />
                                    Descargar Plantilla Excel
                                </Button>

                                {/* Drag and Drop Zone */}
                                <div className="w-full">
                                    {!file ? (
                                        <label className="flex flex-col items-center justify-center w-full h-44 border-2 border-dashed border-border rounded-2xl cursor-pointer bg-card hover:bg-secondary/5 hover:border-secondary/50 transition-all duration-200">
                                            <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                                <UploadCloud className="w-12 h-12 mb-3 text-secondary" />
                                                <p className="mb-1 text-base text-foreground font-semibold">Haz clic para seleccionar o arrastra un archivo</p>
                                                <p className="text-xs text-muted-foreground">Formatos soportados: .xlsx, .xls, .csv</p>
                                            </div>
                                            <input 
                                                type="file" 
                                                className="hidden" 
                                                accept=".xlsx,.xls,.csv"
                                                onChange={handleFileChange}
                                                disabled={loading}
                                            />
                                        </label>
                                    ) : (
                                        <div className="w-full space-y-4">
                                            <div className="p-5 rounded-2xl border-2 border-secondary/20 bg-secondary/5 flex items-center gap-3">
                                                <div className="p-3 bg-secondary/15 text-secondary rounded-xl">
                                                    <FileIcon className="h-8 w-8 text-secondary" />
                                                </div>
                                                <div className="flex-1 min-w-0 text-left">
                                                    <p className="text-sm font-bold truncate">{file.name}</p>
                                                    <p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
                                                </div>
                                                <Button variant="ghost" size="icon" className="hover:bg-secondary/25 text-muted-foreground" onClick={() => setFile(null)} disabled={loading}>
                                                    <X className="h-5 w-5" />
                                                </Button>
                                            </div>

                                            <div className="space-y-2 text-left border-t border-secondary/10 pt-4">
                                                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                                                    Porcentaje de recargo al costo (ej. % de Envío):
                                                </label>
                                                <Input
                                                    type="number"
                                                    placeholder="Ej: 10 para aumentar 10% el costo de los productos"
                                                    value={costPercentage}
                                                    onChange={(e) => setCostPercentage(e.target.value)}
                                                    className="bg-muted/50 border-border/60"
                                                    disabled={loading}
                                                />
                                                <p className="text-[10px] text-muted-foreground/80">
                                                    Opcional. Si se especifica, se incrementará el costo unitario de todos los productos en este porcentaje antes de iniciar la edición.
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Error and validation messages */}
                                {importErrors.length > 0 && (
                                    <div className="w-full space-y-2 max-h-40 overflow-y-auto pr-2 text-left">
                                        <div className="flex items-center gap-2 text-amber-500 mb-2 sticky top-0 bg-card py-1">
                                            <AlertCircle className="h-4 w-4" />
                                            <h4 className="text-xs font-bold">Errores en el archivo</h4>
                                        </div>
                                        {importErrors.map((err, i) => {
                                            const isString = typeof err === 'string';
                                            const rowStr = isString ? (err.match(/^Fila (\d+):/)?.[1] || '') : String(err.fila || '');
                                            const errText = isString ? err.replace(/^Fila \d+:\s*/, '') : err.error;
                                            return (
                                                <div key={i} className="text-[11px] p-2 rounded border border-red-500/10 bg-red-500/5 flex gap-2">
                                                    <span className="font-bold text-red-500 shrink-0">Fila {rowStr}</span>
                                                    <span className="text-foreground/80">{errText}</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}

                                {generalError && (
                                    <div className="w-full p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-xs text-left flex items-center gap-2">
                                        <AlertCircle className="h-4 w-4 shrink-0" />
                                        {generalError}
                                    </div>
                                )}

                                {/* Process Button (Consistent with standard system buttons) */}
                                <Button 
                                    onClick={handleImport}
                                    disabled={!file || loading}
                                    className="w-full bg-secondary hover:bg-secondary/90 text-secondary-foreground font-bold h-12 text-base rounded-2xl shadow-lg shadow-secondary/15 transition-all duration-200 flex items-center justify-center gap-2"
                                >
                                    {loading ? (
                                        <Loader2 className="h-5 w-5 animate-spin" />
                                    ) : (
                                        <ChevronRight className="h-5 w-5" />
                                    )}
                                    Procesar Archivo
                                </Button>
                            </div>

                            {/* Information columns at the bottom */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-8 border-t max-w-4xl mx-auto">
                                <div className="space-y-2 text-left">
                                    <h4 className="font-extrabold text-xs text-secondary uppercase tracking-wider">Columnas Requeridas</h4>
                                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                                        codigo (opcional), nombre, descripcion (atributo variante), costo, precio_lista, stock_inicial, categoria_nombre, marca_nombre (opcional)
                                    </p>
                                </div>
                                <div className="space-y-2 text-left">
                                    <h4 className="font-extrabold text-xs text-secondary uppercase tracking-wider">Mapeo Completo</h4>
                                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                                        Deberás asociar la Marca y la Categoría antes de registrar finalmente.
                                    </p>
                                </div>
                                <div className="space-y-2 text-left">
                                    <h4 className="font-extrabold text-xs text-secondary uppercase tracking-wider">Cero Redundancia</h4>
                                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                                        Deja en blanco la celda de nombre para agregar otra variante al perfume anterior.
                                    </p>
                                </div>
                            </div>

                            {/* Toggle button for manual load */}
                            <div className="text-center pt-4 pb-8">
                                <Button variant="link" className="text-primary font-medium hover:underline text-xs" onClick={() => setUseManualLoad(true)}>
                                    ¿Prefieres ingresar productos manualmente? Usar Carga Rápida Manual
                                </Button>
                            </div>

                            {/* Loads log panel */}
                            <div className="bg-card p-6 rounded-3xl border shadow-sm max-w-4xl mx-auto space-y-6">
                                <div className="flex justify-between items-center border-b pb-4">
                                    <div className="space-y-1 text-left">
                                        <h3 className="text-sm font-bold">Registro de Cargas Masivas</h3>
                                        <p className="text-[11px] text-muted-foreground">Historial de importaciones manuales y por Excel. Puedes retomar la edición en cola de cualquier carga activa.</p>
                                    </div>
                                    <Button variant="outline" size="sm" onClick={fetchCargas} className="h-7 text-xs gap-1">
                                        <Loader2 className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                                        Actualizar
                                    </Button>
                                </div>

                                {cargas.length === 0 ? (
                                    <p className="text-center text-xs text-muted-foreground py-6">No hay registros de cargas masivas anteriores.</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left border-collapse text-xs">
                                            <thead>
                                                <tr className="border-b border-border/40 text-muted-foreground font-bold uppercase tracking-wider text-[10px]">
                                                    <th className="pb-3 pr-4">Fecha</th>
                                                    <th className="pb-3 pr-4">Tipo</th>
                                                    <th className="pb-3 pr-4">Archivo / Detalle</th>
                                                    <th className="pb-3 pr-4 text-center">Productos</th>
                                                    <th className="pb-3 text-right">Acción</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {cargas.map((c, i) => {
                                                    const dateStr = new Date(c.fecha).toLocaleString('es-ES', {
                                                        day: '2-digit',
                                                        month: '2-digit',
                                                        year: 'numeric',
                                                        hour: '2-digit',
                                                        minute: '2-digit'
                                                    });
                                                    const isExcel = c.tipo === 'Excel';
                                                    const hasActive = c.productos_activos && c.productos_activos.length > 0;
                                                    const isOpenInQueue = sessions.some(s => s.sessionId === c.session_id);

                                                    return (
                                                        <tr key={i} className="border-b border-border/20 last:border-0 hover:bg-muted/30 transition-colors">
                                                            <td className="py-3 pr-4 text-muted-foreground">{dateStr}</td>
                                                            <td className="py-3 pr-4">
                                                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                                                    isExcel ? 'bg-emerald-500/10 text-emerald-600' : 'bg-blue-500/10 text-blue-600'
                                                                }`}>
                                                                    {c.tipo}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 pr-4 font-semibold text-foreground max-w-[200px] truncate" title={isExcel ? c.archivo : 'Carga Rápida'}>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="truncate">{isExcel ? (c.archivo || 'Importación Excel') : 'Carga Manual'}</span>
                                                                    {isOpenInQueue && (
                                                                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 shrink-0">
                                                                            Abierta
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                            <td className="py-3 pr-4 text-center">
                                                                <span className="font-bold">{c.productos_activos ? c.productos_activos.length : 0}</span>
                                                                <span className="text-muted-foreground"> / {c.total_productos}</span>
                                                            </td>
                                                            <td className="py-3 text-right">
                                                                {hasActive ? (
                                                                    <Button 
                                                                        size="sm" 
                                                                        variant="secondary"
                                                                        onClick={() => handleEditCargaInQueue(c)}
                                                                        className="h-7 text-[10px] font-bold px-3 gap-1 hover:bg-secondary/80 text-secondary-foreground"
                                                                        disabled={loading}
                                                                    >
                                                                        <Layers className="h-3 w-3" />
                                                                        Editar en Cola
                                                                    </Button>
                                                                ) : (
                                                                    <span className="text-[10px] font-bold text-destructive px-2.5 py-1 bg-destructive/10 rounded-full">
                                                                        Descartada
                                                                    </span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        if (step === 'summary') return (
            <div className="max-w-2xl mx-auto p-12 text-center space-y-8 bg-card rounded-2xl border shadow-lg animate-in zoom-in-95">
                <div className="flex justify-center">
                    <div className="w-20 h-20 rounded-full bg-green-500/10 flex items-center justify-center">
                        <CheckCircle2 className="h-10 w-10 text-green-500" />
                    </div>
                </div>
                
                <div className="space-y-2">
                    <h2 className="text-3xl font-black">¡Productos Creados!</h2>
                    <p className="text-muted-foreground">Se han registrado {session?.productosIds.length} productos base.</p>
                </div>

                <div className="bg-muted/30 rounded-xl p-6 text-left max-h-[300px] overflow-y-auto space-y-2 border">
                    {session?.productosCargados.map((p, i) => (
                        <div key={i} className="flex items-center gap-3 p-2 bg-background rounded-lg border border-border/50">
                            <span className="text-xs font-bold text-muted-foreground w-6">#{i+1}</span>
                            <span className="font-semibold text-sm">{p.nombre}</span>
                        </div>
                    ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-4 pt-4">
                    <Button variant="outline" className="flex-1" onClick={() => setStep('input')}>
                        Cargar más
                    </Button>
                    <Button className="flex-1 gap-2 font-bold text-lg h-12" onClick={() => startQueueEditor(session?.sessionId)}>
                        Editar en Cola <ArrowRight className="h-5 w-5" />
                    </Button>
                </div>
            </div>
        );

        if (step === 'editor') {
            const currentIdx = session ? session.indiceActual : 0;
            const total = session ? session.productosIds.length : 0;
            const progress = total > 0 ? ((currentIdx + 1) / total) * 100 : 0;

            return (
                <div className="max-w-4xl mx-auto space-y-6">
                    <div className="bg-card p-6 rounded-2xl border shadow-sm space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/50">
                            <div className="flex items-center gap-2 flex-wrap">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setStep('input')}
                                    className="h-8 text-xs font-semibold gap-1.5"
                                >
                                    <ArrowLeft className="h-3.5 w-3.5" />
                                    {sessions.length > 1 ? `Pausar / Ver Cargas (${sessions.length})` : 'Pausar / Ver Cargas'}
                                </Button>
                                {session?.label && (
                                    <span className="text-xs font-semibold text-muted-foreground truncate max-w-[220px]">
                                        Cola actual: <strong className="text-foreground">{session.label}</strong>
                                    </span>
                                )}
                            </div>
                            {sessions.length > 1 && session && (
                                <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-semibold text-muted-foreground shrink-0">Cambiar carga:</span>
                                    <Select
                                        value={session.sessionId}
                                        onValueChange={(val) => startQueueEditor(val)}
                                        disabled={loading}
                                    >
                                        <SelectTrigger className="h-8 text-xs w-[210px]">
                                            <SelectValue placeholder="Seleccionar carga" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {sessions.map((s) => (
                                                <SelectItem key={s.sessionId} value={s.sessionId}>
                                                    {(s.label || 'Carga')} ({s.productosIds.length})
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                        </div>
                        <div className="flex justify-between items-end">
                            <div className="space-y-1">
                                <h3 className="text-lg font-bold">Completar Producto {currentIdx + 1} de {total}</h3>
                                <p className="text-2xl font-black text-primary truncate max-w-md">
                                    {currentProductData?.producto?.nombre || "Cargando..."}
                                </p>
                            </div>
                            <span className="text-sm font-black text-muted-foreground">{currentIdx + 1} / {total}</span>
                        </div>
                        <Progress value={progress} className="h-2" />
                    </div>

                    {loading && !currentProductData ? (
                        <div className="flex flex-col items-center justify-center p-20 gap-4">
                            <Loader2 className="h-10 w-10 animate-spin text-primary" />
                            <p className="font-bold text-muted-foreground">Cargando datos del producto...</p>
                        </div>
                    ) : loadError ? (
                        <div className="bg-destructive/10 p-10 rounded-2xl border border-destructive/20 text-center space-y-4">
                            <AlertCircle className="h-10 w-10 text-destructive mx-auto" />
                            <p className="font-bold text-destructive">{loadError}</p>
                            <Button variant="outline" onClick={() => loadProductForEditor(currentIdx)}>Reintentar</Button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            <div className="lg:col-span-2 space-y-6">
                                <div className="bg-card p-6 rounded-2xl border shadow-sm space-y-4">
                                    <h4 className="flex items-center gap-2 font-bold mb-4">
                                        <LayoutPanelTop className="h-4 w-4 text-primary" /> Clasificación
                                    </h4>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center">
                                                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Categoría</label>
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    className="h-6 w-6 text-primary hover:bg-primary/10 rounded-full"
                                                    onClick={() => setIsCatDialogOpen(true)}
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </Button>
                                            </div>
                                            <Select value={selectedCategoria} onValueChange={setSelectedCategoria}>
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Seleccionar Categoría" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {currentProductData?.opciones?.categorias.map((c: any) => (
                                                        <SelectItem key={c.id_categoria} value={String(c.id_categoria)}>{c.nombre}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center">
                                                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Marca</label>
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    className="h-6 w-6 text-primary hover:bg-primary/10 rounded-full"
                                                    onClick={() => setIsBrandDialogOpen(true)}
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </Button>
                                            </div>
                                            <Select value={selectedMarca} onValueChange={setSelectedMarca}>
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Seleccionar Marca" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {currentProductData?.opciones?.marcas.map((m: any) => (
                                                        <SelectItem key={m.id_marca} value={String(m.id_marca)}>{m.nombre}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-card p-6 rounded-2xl border shadow-sm space-y-4">
                                    <div className="flex justify-between items-center mb-4">
                                        <h4 className="flex items-center gap-2 font-bold">
                                            <Layers className="h-4 w-4 text-primary" /> Variantes y Precios
                                        </h4>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="text-primary font-bold"
                                            onClick={() => {
                                                setNewVariant(prev => ({
                                                    ...prev,
                                                    envioPorcentaje: session?.cost_percentage || prev.envioPorcentaje || ''
                                                }));
                                                setShowNewVariantForm(true);
                                            }}
                                        >
                                            + Agregar Variante
                                        </Button>
                                    </div>

                                    {showNewVariantForm && (() => {
                                        const newBaseNum = parseFloat(newVariant.costo);
                                        const newPctNum = parseFloat(newVariant.envioPorcentaje);
                                        const newHasBase = newVariant.costo !== '' && !isNaN(newBaseNum);
                                        const newHasPct = !isNaN(newPctNum) && newPctNum > 0;
                                        const newOfficialCost = computeOfficialCost(newVariant.costo, newVariant.envioPorcentaje);

                                        return (
                                        <div className="p-4 bg-muted/30 border rounded-xl space-y-4">
                                            <div className="grid grid-cols-2 gap-4">
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase font-bold ml-1">Nombre Variante</Label>
                                                    <Input placeholder="Ej: Rojo-M" value={newVariant.nombre} onChange={e => setNewVariant({...newVariant, nombre: e.target.value})} />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase font-bold ml-1">Cód. Barras</Label>
                                                    <Input placeholder="Opcional" value={newVariant.barcode} onChange={e => setNewVariant({...newVariant, barcode: e.target.value})} />
                                                </div>
                                                
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase font-bold ml-1">Costo Base ($) (Opcional)</Label>
                                                    <Input type="number" step="any" min="0" placeholder="0.00" value={newVariant.costo} onChange={e => setNewVariant({...newVariant, costo: e.target.value})} />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label className="text-[10px] uppercase font-bold ml-1 flex items-center gap-1">
                                                        <Truck className="h-3 w-3 text-primary" /> Costo de Envío (%)
                                                    </Label>
                                                    <div className="relative">
                                                        <Input
                                                            type="number"
                                                            step="any"
                                                            min="0"
                                                            placeholder="0"
                                                            className="pr-7"
                                                            value={newVariant.envioPorcentaje}
                                                            onChange={e => setNewVariant({...newVariant, envioPorcentaje: e.target.value})}
                                                        />
                                                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">%</span>
                                                    </div>
                                                </div>

                                                {newHasBase && (
                                                    <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/80 px-3 py-2 text-xs">
                                                        {newHasPct && newOfficialCost !== null ? (
                                                            <>
                                                                <div className="flex items-center gap-2 text-muted-foreground">
                                                                    <span>Antiguo: <span className="line-through font-medium">${newBaseNum.toFixed(2)}</span></span>
                                                                    <ArrowRight className="h-3 w-3" />
                                                                    <Badge variant="secondary" className="text-[10px] font-bold">+{newPctNum}% envío</Badge>
                                                                </div>
                                                                <div className="font-bold text-emerald-600 dark:text-emerald-400">
                                                                    Costo Oficial: ${newOfficialCost.toFixed(2)}
                                                                </div>
                                                            </>
                                                        ) : (
                                                            <div className="text-muted-foreground font-medium">
                                                                Costo Oficial: <span className="font-bold text-foreground">${(newOfficialCost ?? newBaseNum).toFixed(2)}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                <div className="col-span-2 space-y-1">
                                                    <Label className="text-[10px] uppercase font-bold ml-1">Precio ($) (Opcional)</Label>
                                                    <Input type="number" step="any" min="0" placeholder="0.00" value={newVariant.precio} onChange={e => setNewVariant({...newVariant, precio: e.target.value})} />
                                                </div>

                                                {/* Herramienta de Margen de Ganancia para nueva variante */}
                                                <div className="col-span-2 border border-dashed rounded-xl p-2 bg-muted/10 space-y-1 mt-1">
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-[9px] font-bold text-muted-foreground">Calcular precio sugerido (% sobre costo oficial)</span>
                                                    </div>
                                                    <div className="flex flex-wrap gap-1.5 items-center">
                                                        {['30', '40', '50', '100'].map((pct) => (
                                                            <Button
                                                                key={pct}
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-6 text-[8px] px-2 hover:bg-primary/10 hover:text-primary hover:border-primary/30"
                                                                onClick={() => {
                                                                    if (newOfficialCost !== null && newOfficialCost > 0) {
                                                                        const calculated = newOfficialCost * (1 + parseFloat(pct) / 100);
                                                                        setNewVariant({...newVariant, precio: calculated.toFixed(2)});
                                                                    }
                                                                }}
                                                            >
                                                                +{pct}%
                                                            </Button>
                                                        ))}
                                                        <div className="flex items-center gap-1 ml-auto">
                                                            <Input
                                                                type="number"
                                                                placeholder="Otro %"
                                                                className="h-6 text-[8px] w-14 px-1.5 py-0"
                                                                onChange={(e) => {
                                                                    const pctVal = parseFloat(e.target.value);
                                                                    if (!isNaN(pctVal) && newOfficialCost !== null && newOfficialCost > 0) {
                                                                        const calculated = newOfficialCost * (1 + pctVal / 100);
                                                                        setNewVariant({...newVariant, precio: calculated.toFixed(2)});
                                                                    }
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="col-span-2 space-y-2 border-t pt-2 mt-2">
                                                    <Label className="flex justify-between items-center text-[10px] uppercase font-bold">
                                                        Características
                                                        <Button 
                                                            size="sm" 
                                                            variant="outline" 
                                                            className="h-6 text-[9px] px-2"
                                                            onClick={() => setNewVariant({
                                                                ...newVariant, 
                                                                atributos: [...newVariant.atributos, { key: '', value: '' }]
                                                            })}
                                                        >
                                                            + Añadir
                                                        </Button>
                                                    </Label>
                                                    {newVariant.atributos.map((attr, idx) => (
                                                        <div key={idx} className="flex gap-2 items-center">
                                                            <Select 
                                                                value={attr.key} 
                                                                onValueChange={(val) => {
                                                                    const newAttrs = [...newVariant.atributos];
                                                                    newAttrs[idx].key = val;
                                                                    setNewVariant({...newVariant, atributos: newAttrs});
                                                                }}
                                                            >
                                                                <SelectTrigger className="h-8 text-xs flex-1">
                                                                    <SelectValue placeholder="Tipo" />
                                                                </SelectTrigger>
                                                                <SelectContent>
                                                                    {PREDEFINED_ATTRIBUTES.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                                                                </SelectContent>
                                                            </Select>
                                                            <Input 
                                                                placeholder="Valor" 
                                                                className="h-8 text-xs flex-1" 
                                                                value={attr.value}
                                                                onChange={(e) => {
                                                                    const newAttrs = [...newVariant.atributos];
                                                                    newAttrs[idx].value = e.target.value;
                                                                    setNewVariant({...newVariant, atributos: newAttrs});
                                                                }}
                                                            />
                                                            <Button 
                                                                size="icon" 
                                                                variant="ghost" 
                                                                className="h-8 w-8 text-destructive"
                                                                onClick={() => {
                                                                    setNewVariant({
                                                                        ...newVariant,
                                                                        atributos: newVariant.atributos.filter((_, i) => i !== idx)
                                                                    });
                                                                }}
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </Button>
                                                        </div>
                                                    ))}
                                                </div>
                                                
                                                <div className="col-span-2 space-y-1">
                                                    <Label className="text-[10px] uppercase font-bold ml-1">Stock Inicial</Label>
                                                    <Input type="number" value={newVariant.stock} onChange={e => setNewVariant({...newVariant, stock: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="flex justify-end gap-2">
                                                <Button size="sm" variant="ghost" onClick={() => setShowNewVariantForm(false)}>Cancelar</Button>
                                                <Button size="sm" onClick={createNewVariant}>Crear Variante</Button>
                                            </div>
                                        </div>
                                        );
                                    })()}

                                    <div className="space-y-6">
                                        {variantes.map((v: any, i: number) => {
                                            const baseNum = parseFloat(String(v.costo_base ?? ''));
                                            const pctNum = parseFloat(String(v.envio_porcentaje ?? ''));
                                            const hasBaseCost = v.costo_base !== '' && v.costo_base !== null && v.costo_base !== undefined && !isNaN(baseNum);
                                            const hasShippingPct = !isNaN(pctNum) && pctNum > 0;
                                            const officialCost = computeOfficialCost(v.costo_base, v.envio_porcentaje);
                                            const shippingAmount = (hasBaseCost && hasShippingPct && officialCost !== null)
                                                ? Number((officialCost - baseNum).toFixed(2))
                                                : 0;

                                            return (
                                            <div key={v.id_variante_producto || i} className="p-6 border-2 rounded-2xl bg-muted/5 variant-card space-y-6 shadow-sm border-border">
                                                <div className="flex justify-between items-center -mb-2">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-3 h-3 rounded-full bg-primary animate-pulse" />
                                                        <span className="font-black text-xs uppercase tracking-tighter text-muted-foreground">Variante {i + 1}</span>
                                                    </div>
                                                    <span className="text-[10px] font-mono text-muted-foreground bg-muted px-3 py-1 rounded-full border">{v.sku}</span>
                                                </div>

                                                <div className="grid grid-cols-2 gap-4">
                                                    <div className="space-y-1.5">
                                                        <Label className="text-[10px] uppercase font-black text-muted-foreground ml-1">Nombre / Tipo</Label>
                                                        <Input 
                                                            placeholder="Ej: Estándar, Pack x3" 
                                                            value={v.nombre_tipo || v.atributos_json?.Tipo || ''} 
                                                            onChange={(e) => {
                                                                const newVariants = [...variantes];
                                                                newVariants[i].nombre_tipo = e.target.value;
                                                                setVariantes(newVariants);
                                                            }}
                                                        />
                                                    </div>
                                                    <div className="space-y-1.5">
                                                        <Label className="text-[10px] uppercase font-black text-muted-foreground ml-1">Cód. Barras</Label>
                                                        <Input 
                                                            placeholder="Opcional" 
                                                            value={v.codigo_barras || ''} 
                                                            onChange={(e) => handleVariantFieldChange(i, 'codigo_barras', e.target.value)}
                                                            className="codigo-barras"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="space-y-3">
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                        <div className="space-y-1.5">
                                                            <Label className="text-[10px] uppercase font-black text-muted-foreground ml-1">Costo Base ($) (Opcional)</Label>
                                                            <Input 
                                                                type="number" 
                                                                step="any"
                                                                min="0"
                                                                className="h-10 bg-background" 
                                                                value={v.costo_base ?? ''} 
                                                                onChange={(e) => handleVariantFieldChange(i, 'costo_base', e.target.value)}
                                                                placeholder="Ej: 10.00"
                                                            />
                                                        </div>
                                                        <div className="space-y-1.5">
                                                            <Label className="text-[10px] uppercase font-black text-muted-foreground ml-1 flex items-center gap-1.5">
                                                                <Truck className="h-3.5 w-3.5 text-primary" /> Costo de Envío (%)
                                                            </Label>
                                                            <div className="relative">
                                                                <Input 
                                                                    type="number"
                                                                    step="any"
                                                                    min="0"
                                                                    className="h-10 bg-background pr-8" 
                                                                    value={v.envio_porcentaje ?? ''} 
                                                                    onChange={(e) => handleVariantFieldChange(i, 'envio_porcentaje', e.target.value)}
                                                                    placeholder="Ej: 10"
                                                                />
                                                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">%</span>
                                                            </div>
                                                            <div className="flex items-center space-x-2 pt-1 pl-0.5">
                                                                <Checkbox
                                                                    id={`apply-shipping-all-${i}`}
                                                                    checked={applyShippingToAll}
                                                                    onCheckedChange={(checked) => handleToggleApplyShippingToAll(!!checked, i)}
                                                                />
                                                                <label
                                                                    htmlFor={`apply-shipping-all-${i}`}
                                                                    className="text-[11px] font-medium text-muted-foreground cursor-pointer select-none leading-tight"
                                                                >
                                                                    Aplicar mismo % al resto de productos de la lista
                                                                </label>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Comparativa Costo Antiguo vs Nuevo Oficial */}
                                                    {hasBaseCost ? (
                                                        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                                                            hasShippingPct
                                                                ? 'bg-emerald-500/5 border-emerald-500/25'
                                                                : 'bg-muted/20 border-border/60'
                                                        }`}>
                                                            {hasShippingPct && officialCost !== null ? (
                                                                <>
                                                                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                                                                        <span>
                                                                            Antiguo: <span className="line-through font-semibold">${baseNum.toFixed(2)}</span>
                                                                        </span>
                                                                        <ArrowRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                                                        <Badge variant="secondary" className="text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
                                                                            +{pctNum}% envío (+${shippingAmount.toFixed(2)})
                                                                        </Badge>
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5 font-black text-emerald-700 dark:text-emerald-400">
                                                                        <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground">Costo Oficial:</span>
                                                                        <span className="text-sm">${officialCost.toFixed(2)}</span>
                                                                    </div>
                                                                </>
                                                            ) : (
                                                                <div className="flex items-center justify-between w-full text-muted-foreground">
                                                                    <span>Costo Oficial (sin recargo de envío):</span>
                                                                    <span className="font-bold text-foreground">${(officialCost ?? baseNum).toFixed(2)}</span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : hasShippingPct ? (
                                                        <p className="text-[11px] text-primary/80 font-medium px-1">
                                                            Se sumará +{pctNum}% de envío automáticamente al ingresar el costo base.
                                                        </p>
                                                    ) : null}

                                                    <div className="space-y-1.5 pt-1">
                                                        <Label className="text-[10px] uppercase font-black text-muted-foreground ml-1">Precio ($) (Opcional)</Label>
                                                        <Input 
                                                            type="number" 
                                                            step="any"
                                                            min="0"
                                                            className="precio-lista h-10 bg-background font-bold text-primary border-primary/20" 
                                                            value={v.precio_lista ?? ''} 
                                                            onChange={(e) => handleVariantFieldChange(i, 'precio_lista', e.target.value)}
                                                            placeholder="Ej: 15.00"
                                                        />
                                                    </div>
                                                </div>

                                                {/* Herramienta de Margen de Ganancia */}
                                                <div className="border border-dashed rounded-xl p-3 bg-muted/20 space-y-2 mt-1">
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-[10px] font-bold text-muted-foreground">
                                                            Calcular precio sugerido (% sobre {hasShippingPct ? 'costo oficial' : 'costo'})
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-wrap gap-1.5 items-center">
                                                        {['30', '40', '50', '100'].map((pct) => (
                                                            <Button
                                                                key={pct}
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-7 text-[9px] px-2.5 hover:bg-primary/10 hover:text-primary hover:border-primary/30"
                                                                onClick={() => {
                                                                    if (officialCost !== null && officialCost > 0) {
                                                                        const calculated = officialCost * (1 + parseFloat(pct) / 100);
                                                                        const newVariants = [...variantes];
                                                                        newVariants[i].precio_lista = parseFloat(calculated.toFixed(2));
                                                                        setVariantes(newVariants);
                                                                    }
                                                                }}
                                                            >
                                                                +{pct}%
                                                            </Button>
                                                        ))}
                                                        <div className="flex items-center gap-1 ml-auto">
                                                            <Input
                                                                type="number"
                                                                placeholder="Otro %"
                                                                className="h-7 text-[9px] w-16 px-1.5 py-0"
                                                                onChange={(e) => {
                                                                    const pctVal = parseFloat(e.target.value);
                                                                    if (!isNaN(pctVal) && officialCost !== null && officialCost > 0) {
                                                                        const calculated = officialCost * (1 + pctVal / 100);
                                                                        const newVariants = [...variantes];
                                                                        newVariants[i].precio_lista = parseFloat(calculated.toFixed(2));
                                                                        setVariantes(newVariants);
                                                                    }
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* DYNAMIC ATTRIBUTES BAR */}
                                                <div className="space-y-2 pt-2 border-t border-dashed">
                                                    <Label className="flex justify-between items-center text-[10px] uppercase font-black text-muted-foreground">
                                                        Características
                                                        <Button 
                                                            size="sm" 
                                                            variant="ghost" 
                                                            className="h-6 text-[9px] hover:bg-primary/10 text-primary"
                                                            onClick={() => addAttribute(i)}
                                                        >
                                                            + Añadir Atributo
                                                        </Button>
                                                    </Label>
                                                    <div className="space-y-2">
                                                        {v.atributos?.map((attr: any, attrIdx: number) => (
                                                            <div key={attrIdx} className="flex gap-2 items-center animate-in slide-in-from-left-2 duration-200">
                                                                <Select 
                                                                    value={attr.key} 
                                                                    onValueChange={(val) => handleAttributeChange(i, attrIdx, 'key', val)}
                                                                >
                                                                    <SelectTrigger className="h-8 text-xs flex-[0.7]">
                                                                        <SelectValue placeholder="Tipo" />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        {PREDEFINED_ATTRIBUTES.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                                                                    </SelectContent>
                                                                </Select>
                                                                <Input 
                                                                    placeholder="Valor" 
                                                                    className="h-8 text-xs flex-1" 
                                                                    value={attr.value}
                                                                    onChange={(e) => handleAttributeChange(i, attrIdx, 'value', e.target.value)}
                                                                />
                                                                <Button 
                                                                    size="icon" 
                                                                    variant="ghost" 
                                                                    className="h-8 w-8 text-destructive hover:bg-destructive/10"
                                                                    onClick={() => removeAttribute(i, attrIdx)}
                                                                >
                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                </Button>
                                                            </div>
                                                        ))}
                                                        {(!v.atributos || v.atributos.length === 0) && (
                                                            <p className="text-[10px] text-muted-foreground italic ml-1">Sin características adicionales.</p>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="space-y-1.5 pt-2 border-t border-dashed">
                                                    <Label className="text-[10px] uppercase font-black text-primary ml-1">Stock Actual</Label>
                                                    <Input 
                                                        type="number" 
                                                        className="stock-inicial h-11 bg-primary/5 font-black text-lg text-center" 
                                                        value={v.stock_inicial ?? v.stock_actual ?? 0} 
                                                        onChange={(e) => handleVariantFieldChange(i, 'stock_inicial', e.target.value)}
                                                    />
                                                </div>
                                            </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-6">
                                <div className="bg-card p-5 rounded-2xl border shadow-sm space-y-4">
                                    <div className="flex items-center justify-between">
                                        <h4 className="flex items-center gap-2 font-bold text-sm">
                                            <ImageIcon className="h-4 w-4 text-primary" /> Imágenes
                                        </h4>
                                        {(existingImages.length > 0 || imagePreviews.length > 0) && (
                                            <Badge variant="outline" className="text-[10px] font-semibold">
                                                {existingImages.length + imagePreviews.length}
                                            </Badge>
                                        )}
                                    </div>

                                    {existingImages.length > 0 && (
                                        <div className="space-y-2">
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                                Imágenes actuales ({existingImages.length})
                                            </p>
                                            <div className="grid grid-cols-3 gap-2">
                                                {existingImages.map((img) => (
                                                    <div key={img.id_imagen_producto} className="relative group aspect-square rounded-lg overflow-hidden border bg-muted/20">
                                                        <img src={img.url} className="w-full h-full object-cover" alt="Imagen actual" />
                                                        {img.es_principal && (
                                                            <span
                                                                className="absolute top-1 left-1 bg-primary/90 text-primary-foreground rounded-full p-0.5 shadow-sm"
                                                                title="Imagen principal"
                                                            >
                                                                <Star className="h-2.5 w-2.5 fill-current" />
                                                            </span>
                                                        )}
                                                        <Button
                                                            type="button"
                                                            size="icon"
                                                            variant="destructive"
                                                            className="absolute top-1 right-1 h-5 w-5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                                                            onClick={() => handleDeleteExistingImage(img.id_imagen_producto)}
                                                            title="Eliminar imagen"
                                                        >
                                                            <X className="h-2.5 w-2.5" />
                                                        </Button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    
                                    <label className="flex items-center gap-3 w-full py-3.5 px-4 border-2 border-dashed rounded-xl cursor-pointer bg-muted/20 hover:bg-primary/5 transition-colors border-border hover:border-primary/50">
                                        <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                                            <UploadCloud className="h-5 w-5" />
                                        </div>
                                        <div className="min-w-0 text-left">
                                            <p className="text-xs font-bold text-foreground truncate">Subir imágenes</p>
                                            <p className="text-[10px] text-muted-foreground">Click para seleccionar archivos</p>
                                        </div>
                                        <input type="file" multiple className="hidden" accept="image/*" onChange={handleImageSelect} />
                                    </label>

                                    {imagePreviews.length > 0 && (
                                        <div className="space-y-2">
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                                Por subir ({imagePreviews.length})
                                            </p>
                                            <div className="grid grid-cols-3 gap-2">
                                                {imagePreviews.map((src, i) => (
                                                    <div key={i} className="relative aspect-square rounded-lg overflow-hidden border">
                                                        <img src={src} className="w-full h-full object-cover" alt="Preview" />
                                                        <Button 
                                                            type="button"
                                                            size="icon" 
                                                            variant="destructive" 
                                                            className="absolute top-1 right-1 h-5 w-5 rounded-full"
                                                            onClick={() => removeImage(i)}
                                                        >
                                                            <X className="h-2.5 w-2.5" />
                                                        </Button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="bg-card p-6 rounded-2xl border shadow-sm space-y-4 sticky top-6">
                                    <Button className="w-full h-12 font-bold gap-2 text-lg shadow-lg shadow-primary/20" onClick={nextProduct} disabled={loading} id="btn-guardar-sig">
                                        {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}
                                        Guardar y Sig.
                                    </Button>
                                    <div className="grid grid-cols-2 gap-2">
                                        <Button variant="outline" className="gap-2" onClick={prevProduct} disabled={currentIdx === 0}>
                                            <ArrowLeft className="h-4 w-4" /> Ant.
                                        </Button>
                                        <Button variant="ghost" className="gap-2 group" onClick={skipProduct}>
                                            Saltar <SkipForward className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        if (step === 'fin') return (
            <div className="max-w-md mx-auto p-12 text-center space-y-8 bg-card rounded-2xl border shadow-xl animate-in fade-in slide-in-from-bottom-4">
                <div className="text-8xl">🎉</div>
                <div className="space-y-2">
                    <h2 className="text-3xl font-black text-green-500">¡Todo listo!</h2>
                    <p className="text-muted-foreground text-lg">
                        Has completado la configuración de todos los productos de esta cola.
                    </p>
                </div>
                
                <div className="flex flex-col gap-3">
                    {sessions.length > 0 && (
                        <Button className="w-full h-12 font-bold gap-2" onClick={() => setStep('input')}>
                            <Layers className="h-4 w-4" />
                            Ver otras cargas pendientes ({sessions.length})
                        </Button>
                    )}
                    <Button
                        variant={sessions.length > 0 ? "outline" : "default"}
                        className="w-full h-12 font-bold"
                        onClick={() => window.location.href = '/dashboard/products'}
                    >
                        Ver en Inventario
                    </Button>
                    <Button variant="outline" onClick={() => setStep('input')}>
                        Cargar más productos
                    </Button>
                </div>
            </div>
        );

        return null;
    };

    return (
        <>
            {renderStepContent()}

            <Dialog open={isCatDialogOpen} onOpenChange={setIsCatDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Nueva Categoría</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label>Nombre de la Categoría</Label>
                            <Input 
                                placeholder="Ej: Calzado, Accesorios..." 
                                value={newCatName} 
                                onChange={e => setNewCatName(e.target.value)}
                                autoFocus
                                onKeyDown={(e) => e.key === 'Enter' && handleQuickCreateCategory()}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setIsCatDialogOpen(false)}>Cancelar</Button>
                        <Button onClick={handleQuickCreateCategory} disabled={loading || !newCatName}>
                            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Plus className="h-4 w-4 mr-2" />}
                            Crear Categoría
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={isBrandDialogOpen} onOpenChange={setIsBrandDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Nueva Marca</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label>Nombre de la Marca</Label>
                            <Input 
                                placeholder="Ej: Nike, Adidas..." 
                                value={newBrandName} 
                                onChange={e => setNewBrandName(e.target.value)}
                                autoFocus
                                onKeyDown={(e) => e.key === 'Enter' && handleQuickCreateBrand()}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setIsBrandDialogOpen(false)}>Cancelar</Button>
                        <Button onClick={handleQuickCreateBrand} disabled={loading || !newBrandName}>
                            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Plus className="h-4 w-4 mr-2" />}
                            Crear Marca
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={isCargaRecargoDialogOpen} onOpenChange={setIsCargaRecargoDialogOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle className="text-lg font-bold">Recargo de Envío / Costo (Opcional)</DialogTitle>
                        <p className="text-xs text-muted-foreground">
                            ¿Deseas agregar un porcentaje de recargo al costo de los productos de esta carga? Se aplicará de forma temporal en la vista de edición para que puedas revisarlo y modificarlo antes de guardar.
                        </p>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid grid-cols-4 items-center gap-4">
                            <Label htmlFor="carga-percentage" className="text-right text-xs font-semibold">
                                Porcentaje %
                            </Label>
                            <Input
                                id="carga-percentage"
                                type="number"
                                placeholder="Ej: 10 para aumentar 10%"
                                value={cargaRecargoPercentage}
                                onChange={(e) => setCargaRecargoPercentage(e.target.value)}
                                className="col-span-3 text-sm h-10"
                                min="0"
                                step="any"
                                autoFocus
                                onKeyDown={(e) => e.key === 'Enter' && handleConfirmCargaQueue()}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setIsCargaRecargoDialogOpen(false);
                                setSelectedCargaForQueue(null);
                                setCargaRecargoPercentage('');
                            }}
                            className="text-xs font-semibold"
                        >
                            Cancelar
                        </Button>
                        <Button
                            onClick={handleConfirmCargaQueue}
                            className="bg-primary text-primary-foreground font-semibold text-xs h-10 px-4"
                        >
                            Iniciar Edición en Cola
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
};
