import { useState } from 'react'
import { Plus, Trash2, Video, Quote, Image as ImageIcon, ArrowUp, ArrowDown, Layout, Settings, Footprints, Share2, Info, Target } from 'lucide-react'
import Button from '@/components/common/Button'
import ImageUploader from '@/components/admin/ImageUploader'
import VideoUploader from '@/components/admin/VideoUploader'
import ContentSaveBar from '@/components/admin/ContentSaveBar'
import { TextField, Section, inputCls, ImageVariantPicker } from '@/components/admin/ContentFields'
import { useSiteStore } from '@/store/useSiteStore'
import { HOME_ASPECT_RATIOS, HOME_MAX_IMAGE_MB, HOME_MAX_VIDEO_MB } from '@/lib/mediaFormats'
import { cn } from '@/lib/cn'

const TABS = [
  { id: 'home', label: 'Home', icon: Layout },
  { id: 'sobre-nosotros', label: 'Sobre Nosotros', icon: Info },
  { id: 'categorias', label: 'Catálogo', icon: Settings },
  { id: 'footer', label: 'Footer', icon: Footprints },
  { id: 'redes', label: 'Redes & Contacto', icon: Share2 },
]

const KIND_STYLES = {
  video: { border: 'border-l-blue-500', badge: 'bg-blue-500/10 text-blue-600' },
  photo: { border: 'border-l-emerald-500', badge: 'bg-emerald-500/10 text-emerald-600' },
  testimonial: { border: 'border-l-amber-500', badge: 'bg-amber-500/10 text-amber-600' },
}

function SimpleListEditor({ title, desc, placeholder, items, onAdd, onRemove }) {
  const [value, setValue] = useState('')

  const add = () => {
    const v = value.trim()
    if (!v) return
    onAdd(v)
    setValue('')
  }

  return (
    <Section title={title} desc={desc}>
      <div className="flex gap-2">
        <input
          className={inputCls}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
          placeholder={placeholder}
        />
        <Button size="sm" variant="glass" icon={Plus} onClick={add}>Agregar</Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {items.map((item) => (
          <span
            key={item}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-solid px-3 py-1.5 text-sm text-ink shadow-xs transition-shadow hover:shadow-sm"
          >
            {item}
            <button
              onClick={() => onRemove(item)}
              className="text-ink-3 transition-colors hover:text-neifert"
              aria-label={`Borrar ${item}`}
            >
              <Trash2 size={13} />
            </button>
          </span>
        ))}
        {items.length === 0 && <p className="text-sm text-ink-3">Vacío. Agregá uno arriba.</p>}
      </div>
    </Section>
  )
}

function HeroSlideEditor({ slide, index, count, onUpdate, onRemove, onReorder }) {
  const [variant, setVariant] = useState('desktop')

  return (
    <div className="rounded-xl border border-line bg-surface-solid p-4 shadow-xs transition-shadow hover:shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neifert">
          <ImageIcon size={14} />
          Imagen {index + 1}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onReorder(-1)}
            disabled={index === 0}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-line hover:text-ink disabled:opacity-30"
            aria-label="Mover antes"
          >
            <ArrowUp size={15} />
          </button>
          <button
            onClick={() => onReorder(1)}
            disabled={index === count - 1}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-line hover:text-ink disabled:opacity-30"
            aria-label="Mover después"
          >
            <ArrowDown size={15} />
          </button>
          <button
            onClick={onRemove}
            className="ml-1 grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface hover:text-neifert"
            aria-label="Borrar"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Título" value={slide.title} onChange={(v) => onUpdate({ title: v })} />
        <TextField label="Subtítulo" value={slide.subtitle} onChange={(v) => onUpdate({ subtitle: v })} />
        <div className="sm:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-xs text-ink-3">
              {variant === 'desktop' ? 'Versión para pantallas de escritorio.' : 'Versión para celulares. Si no se carga, se usa la de escritorio.'}
            </p>
            <ImageVariantPicker
              variant={variant}
              onChange={setVariant}
              hasDesktop={Boolean(slide.image)}
              hasMobile={Boolean(slide.imageMobile)}
            />
          </div>
          {variant === 'desktop' ? (
            <ImageUploader
              key="desktop"
              multiple={false}
              aspectRatio={HOME_ASPECT_RATIOS.carousel}
              maxSizeMB={HOME_MAX_IMAGE_MB}
              value={slide.image ? [slide.image] : []}
              onChange={(urls) => onUpdate({ image: urls[0] || '' })}
            />
          ) : (
            <ImageUploader
              key="mobile"
              multiple={false}
              aspectRatio={HOME_ASPECT_RATIOS.heroMobile}
              maxSizeMB={HOME_MAX_IMAGE_MB}
              value={slide.imageMobile ? [slide.imageMobile] : []}
              onChange={(urls) => onUpdate({ imageMobile: urls[0] || '' })}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function CatalogTab() {
  const categories = useSiteStore((s) => s.categories)
  const addCategory = useSiteStore((s) => s.addCategory)
  const updateCategory = useSiteStore((s) => s.updateCategory)
  const removeCategory = useSiteStore((s) => s.removeCategory)
  const [newLabel, setNewLabel] = useState('')

  const fuelTypes = useSiteStore((s) => s.fuelTypes)
  const addFuelType = useSiteStore((s) => s.addFuelType)
  const removeFuelType = useSiteStore((s) => s.removeFuelType)

  const transmissions = useSiteStore((s) => s.transmissions)
  const addTransmission = useSiteStore((s) => s.addTransmission)
  const removeTransmission = useSiteStore((s) => s.removeTransmission)

  const add = () => {
    const label = newLabel.trim()
    if (!label) return
    addCategory(label)
    setNewLabel('')
  }

  return (
    <div className="space-y-6">
      <Section title="Categorías de vehículos" desc="Se usan en los chips del catálogo y al elegir categoría de cada vehículo.">
        <div className="flex gap-2">
          <input
            className={inputCls}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
            placeholder="Nueva categoría (ej: Deportivo, Familiar…)"
          />
          <Button size="sm" variant="glass" icon={Plus} onClick={add}>Agregar</Button>
        </div>

        <div className="mt-4 space-y-2">
          {categories.map((c) => (
            <div key={c.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface-solid px-3 py-2.5 transition-shadow hover:shadow-xs">
              <input
                className={cn(inputCls, 'h-10 border-0 bg-transparent px-2')}
                value={c.label}
                onChange={(e) => updateCategory(c.id, e.target.value)}
              />
              <span className="shrink-0 font-mono text-[11px] text-ink-3">{c.id}</span>
              <button
                onClick={() => removeCategory(c.id)}
                className="shrink-0 text-ink-3 transition-colors hover:text-neifert"
                aria-label="Borrar categoría"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {categories.length === 0 && <p className="text-sm text-ink-3">No hay categorías. Agregá una arriba.</p>}
        </div>
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        <SimpleListEditor
          title="Tipos de combustible"
          desc="Opciones del select al cargar un vehículo."
          placeholder="Nuevo tipo (ej: GNC)"
          items={fuelTypes}
          onAdd={addFuelType}
          onRemove={removeFuelType}
        />

        <SimpleListEditor
          title="Tipos de caja"
          desc="Opciones del select de transmisión."
          placeholder="Nuevo tipo (ej: CVT)"
          items={transmissions}
          onAdd={addTransmission}
          onRemove={removeTransmission}
        />
      </div>
    </div>
  )
}

function HomeTab() {
  const home = useSiteStore((s) => s.home)
  const setHome = useSiteStore((s) => s.setHome)
  const stories = useSiteStore((s) => s.stories)
  const addStory = useSiteStore((s) => s.addStory)
  const updateStory = useSiteStore((s) => s.updateStory)
  const removeStory = useSiteStore((s) => s.removeStory)
  const heroSlides = useSiteStore((s) => s.heroSlides)
  const addHeroSlide = useSiteStore((s) => s.addHeroSlide)
  const updateHeroSlide = useSiteStore((s) => s.updateHeroSlide)
  const removeHeroSlide = useSiteStore((s) => s.removeHeroSlide)
  const reorderHeroSlide = useSiteStore((s) => s.reorderHeroSlide)
  const [ctaVariant, setCtaVariant] = useState('desktop')

  return (
    <div className="space-y-6">
      <Section
        title="Carrusel del hero"
        desc="Imágenes a pantalla completa que rotan automáticamente. Cada una tiene su propio texto superpuesto."
        action={
          <Button size="sm" variant="glass" icon={Plus} onClick={() => addHeroSlide({ title: '', subtitle: '', image: '' })}>
            Agregar imagen
          </Button>
        }
      >
        <div className="space-y-3">
          {heroSlides.map((slide, i) => (
            <HeroSlideEditor
              key={slide.id}
              slide={slide}
              index={i}
              count={heroSlides.length}
              onUpdate={(partial) => updateHeroSlide(slide.id, partial)}
              onRemove={() => removeHeroSlide(slide.id)}
              onReorder={(dir) => reorderHeroSlide(slide.id, dir)}
            />
          ))}
          {heroSlides.length === 0 && (
            <div className="flex min-h-[100px] items-center justify-center rounded-xl border-2 border-dashed border-line text-sm text-ink-3">
              No hay imágenes en el carrusel. Agregá una arriba.
            </div>
          )}
        </div>
      </Section>

      <Section title="Encabezado (Hero)" desc="Texto principal debajo del carrusel.">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Badge" value={home.heroBadge} onChange={(v) => setHome({ heroBadge: v })} />
          <div />
          <TextField label="Título — inicio" value={home.heroTitleA} onChange={(v) => setHome({ heroTitleA: v })} />
          <TextField label="Palabra destacada (roja)" value={home.heroTitleEm} onChange={(v) => setHome({ heroTitleEm: v })} />
          <TextField label="Título — final" value={home.heroTitleB} onChange={(v) => setHome({ heroTitleB: v })} className="sm:col-span-2" />
          <TextField label="Subtítulo" value={home.heroSubtitle} onChange={(v) => setHome({ heroSubtitle: v })} textarea className="sm:col-span-2" />
        </div>
      </Section>

      <Section title="Llamado a la acción (CTA)" desc="Sección con botones al final de la home.">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Título — inicio" value={home.ctaTitleA} onChange={(v) => setHome({ ctaTitleA: v })} />
          <TextField label="Palabra destacada (rojo)" value={home.ctaTitleEm} onChange={(v) => setHome({ ctaTitleEm: v })} />
          <TextField label="Título — final" value={home.ctaTitleB} onChange={(v) => setHome({ ctaTitleB: v })} />
          <TextField label="Subtítulo" value={home.ctaSubtitle} onChange={(v) => setHome({ ctaSubtitle: v })} textarea className="sm:col-span-2" />
          <div className="sm:col-span-2">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-xs text-ink-3">
                {ctaVariant === 'desktop' ? 'Versión para pantallas de escritorio.' : 'Versión para celulares. Si no se carga, se usa la de escritorio.'}
              </p>
              <ImageVariantPicker
                variant={ctaVariant}
                onChange={setCtaVariant}
                hasDesktop={Boolean(home.ctaImage)}
                hasMobile={Boolean(home.ctaImageMobile)}
              />
            </div>
            {ctaVariant === 'desktop' ? (
              <ImageUploader
                key="desktop"
                multiple={false}
                aspectRatio={HOME_ASPECT_RATIOS.cta}
                maxSizeMB={HOME_MAX_IMAGE_MB}
                value={home.ctaImage ? [home.ctaImage] : []}
                onChange={(urls) => setHome({ ctaImage: urls[0] || '' })}
              />
            ) : (
              <ImageUploader
                key="mobile"
                multiple={false}
                aspectRatio={HOME_ASPECT_RATIOS.story}
                maxSizeMB={HOME_MAX_IMAGE_MB}
                value={home.ctaImageMobile ? [home.ctaImageMobile] : []}
                onChange={(urls) => setHome({ ctaImageMobile: urls[0] || '' })}
              />
            )}
          </div>
        </div>
      </Section>

      <Section
        title="Historias"
        desc="Tarjetas editoriales que aparecen en zig-zag en la home. Videos, fotos y testimonios."
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="glass" icon={Video} onClick={() => addStory({ kind: 'video', title: '', caption: '', duration: '', video_url: '', poster_url: '' })}>
              Video
            </Button>
            <Button size="sm" variant="glass" icon={ImageIcon} onClick={() => addStory({ kind: 'photo', title: '', caption: '', poster_url: '' })}>
              Foto
            </Button>
            <Button size="sm" variant="glass" icon={Quote} onClick={() => addStory({ kind: 'testimonial', quote: '', author_name: '', author_role: '' })}>
              Testimonio
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {stories.map((st) => {
            const ks = KIND_STYLES[st.kind] || KIND_STYLES.photo
            return (
              <div
                key={st.id}
                className={cn(
                  'rounded-xl border border-line bg-surface-solid shadow-xs transition-shadow hover:shadow-sm',
                  'border-l-4', ks.border
                )}
              >
                <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                  <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider', ks.badge)}>
                    {st.kind === 'video' ? <Video size={12} /> : st.kind === 'photo' ? <ImageIcon size={12} /> : <Quote size={12} />}
                    {st.kind === 'video' ? 'Video' : st.kind === 'photo' ? 'Foto' : 'Testimonio'}
                  </span>
                  <button
                    onClick={() => removeStory(st.id)}
                    className="grid h-7 w-7 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface hover:text-neifert"
                    aria-label="Borrar"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <div className="p-4">
                  {st.kind === 'video' && (() => {
                    const hasVideo = Boolean(st.video_url)
                    const hasPoster = Boolean(st.poster_url)
                    // Una historia es un video O una imagen, nunca las dos: al
                    // elegir una se oculta la otra. (Si ambas quedaron cargadas
                    // por datos viejos, se muestran las dos para poder corregir.)
                    const showVideo = !hasPoster || hasVideo
                    const showImage = !hasVideo || hasPoster
                    return (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField label="Título" value={st.title} onChange={(v) => updateStory(st.id, { title: v })} />
                      <TextField label="Caption" value={st.caption} onChange={(v) => updateStory(st.id, { caption: v })} />
                      <TextField label="Duración (opcional)" value={st.duration} onChange={(v) => updateStory(st.id, { duration: v })} />
                      {showVideo && (
                        <TextField label="URL externa (opcional)" value={st.video_url} onChange={(v) => updateStory(st.id, { video_url: v })} placeholder="https://…/video.mp4" />
                      )}
                      <p className="text-xs text-ink-3 sm:col-span-2">
                        Subí un video <span className="font-semibold">o</span> una imagen — no ambos.
                      </p>
                      {showVideo && (
                        <div className="sm:col-span-2">
                          <VideoUploader
                            value={st.video_url}
                            onChange={(url) => updateStory(st.id, { video_url: url })}
                            maxSizeMB={HOME_MAX_VIDEO_MB}
                            aspectRatio={HOME_ASPECT_RATIOS.story}
                          />
                        </div>
                      )}
                      {showImage && (
                        <div className="sm:col-span-2">
                          <ImageUploader
                            multiple={false}
                            aspectRatio={HOME_ASPECT_RATIOS.story}
                            maxSizeMB={HOME_MAX_IMAGE_MB}
                            value={st.poster_url ? [st.poster_url] : []}
                            onChange={(urls) => updateStory(st.id, { poster_url: urls[0] || '' })}
                          />
                        </div>
                      )}
                    </div>
                    )
                  })()}

                  {st.kind === 'photo' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField label="Título" value={st.title} onChange={(v) => updateStory(st.id, { title: v })} />
                      <TextField label="Caption" value={st.caption} onChange={(v) => updateStory(st.id, { caption: v })} />
                      <div className="sm:col-span-2">
                        <ImageUploader
                          multiple={false}
                          aspectRatio={HOME_ASPECT_RATIOS.story}
                          maxSizeMB={HOME_MAX_IMAGE_MB}
                          value={st.poster_url ? [st.poster_url] : []}
                          onChange={(urls) => updateStory(st.id, { poster_url: urls[0] || '' })}
                        />
                      </div>
                    </div>
                  )}

                  {st.kind === 'testimonial' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField label="Cita" value={st.quote} onChange={(v) => updateStory(st.id, { quote: v })} textarea className="sm:col-span-2" />
                      <TextField label="Autor" value={st.author_name} onChange={(v) => updateStory(st.id, { author_name: v })} />
                      <TextField label="Rol" value={st.author_role} onChange={(v) => updateStory(st.id, { author_role: v })} />
                    </div>
                  )}
                </div>
              </div>
            )
          })}
          {stories.length === 0 && (
            <div className="flex min-h-[100px] items-center justify-center rounded-xl border-2 border-dashed border-line text-sm text-ink-3">
              No hay historias. Agregá una arriba.
            </div>
          )}
        </div>
      </Section>
    </div>
  )
}

function SobreNosotrosItemEditor({ item, index, count, onUpdate, onRemove, onReorder }) {
  return (
    <div className="rounded-xl border border-line bg-surface-solid p-4 shadow-xs transition-shadow hover:shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neifert">
          <Video size={14} />
          Bloque {index + 1}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onReorder(-1)}
            disabled={index === 0}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-line hover:text-ink disabled:opacity-30"
            aria-label="Mover antes"
          >
            <ArrowUp size={15} />
          </button>
          <button
            onClick={() => onReorder(1)}
            disabled={index === count - 1}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-line hover:text-ink disabled:opacity-30"
            aria-label="Mover después"
          >
            <ArrowDown size={15} />
          </button>
          <button
            onClick={onRemove}
            className="ml-1 grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface hover:text-neifert"
            aria-label="Borrar"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Título" value={item.title} onChange={(v) => onUpdate({ title: v })} className="sm:col-span-2" />
        <TextField label="Texto" value={item.text} onChange={(v) => onUpdate({ text: v })} textarea className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <p className="mb-2 text-xs text-ink-3">Video vertical con sonido.</p>
          <VideoUploader
            value={item.video_url}
            onChange={(url) => onUpdate({ video_url: url })}
            maxSizeMB={HOME_MAX_VIDEO_MB}
            aspectRatio={HOME_ASPECT_RATIOS.heroMobile}
          />
        </div>
      </div>
    </div>
  )
}

function MisionVisionEditor({ entry, index, count, onUpdate, onRemove, onReorder }) {
  return (
    <div className="rounded-xl border border-line bg-surface-solid p-4 shadow-xs transition-shadow hover:shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neifert">
          <Target size={14} />
          {entry.title?.trim() || `Sección ${index + 1}`}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onReorder(-1)}
            disabled={index === 0}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-line hover:text-ink disabled:opacity-30"
            aria-label="Mover antes"
          >
            <ArrowUp size={15} />
          </button>
          <button
            onClick={() => onReorder(1)}
            disabled={index === count - 1}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-line hover:text-ink disabled:opacity-30"
            aria-label="Mover después"
          >
            <ArrowDown size={15} />
          </button>
          <button
            onClick={onRemove}
            className="ml-1 grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface hover:text-neifert"
            aria-label="Borrar"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="grid gap-4">
        <TextField label="Título" value={entry.title} onChange={(v) => onUpdate({ title: v })} placeholder="MISIÓN" />
        <TextField label="Descripción" value={entry.text} onChange={(v) => onUpdate({ text: v })} textarea />
      </div>
    </div>
  )
}

function SobreNosotrosTab() {
  const sobreNosotros = useSiteStore((s) => s.sobreNosotros)
  const setHeading = useSiteStore((s) => s.setSobreNosotrosHeading)
  const addItem = useSiteStore((s) => s.addSobreNosotrosItem)
  const updateItem = useSiteStore((s) => s.updateSobreNosotrosItem)
  const removeItem = useSiteStore((s) => s.removeSobreNosotrosItem)
  const reorderItem = useSiteStore((s) => s.reorderSobreNosotrosItem)
  const addMV = useSiteStore((s) => s.addSobreNosotrosMV)
  const updateMV = useSiteStore((s) => s.updateSobreNosotrosMV)
  const removeMV = useSiteStore((s) => s.removeSobreNosotrosMV)
  const reorderMV = useSiteStore((s) => s.reorderSobreNosotrosMV)
  const items = Array.isArray(sobreNosotros) ? sobreNosotros : sobreNosotros?.items || []
  const misionVision = Array.isArray(sobreNosotros) ? [] : sobreNosotros?.misionVision || []
  const heading = Array.isArray(sobreNosotros) ? '' : sobreNosotros?.heading || ''

  return (
    <div className="space-y-6">
      <Section title="Encabezado" desc="Título principal de la página /sobre-nosotros.">
        <TextField label="Título" value={heading} onChange={setHeading} />
      </Section>

      <Section
        title="Bloques"
        desc="Video vertical + título/texto que se muestran en zig-zag en /sobre-nosotros."
        action={
          <Button size="sm" variant="glass" icon={Plus} onClick={() => addItem({})}>
            Agregar bloque
          </Button>
        }
      >
        <div className="space-y-3">
          {items.map((item, i) => (
            <SobreNosotrosItemEditor
              key={item.id}
              item={item}
              index={i}
              count={items.length}
              onUpdate={(partial) => updateItem(item.id, partial)}
              onRemove={() => removeItem(item.id)}
              onReorder={(dir) => reorderItem(item.id, dir)}
            />
          ))}
          {items.length === 0 && (
            <div className="flex min-h-[100px] items-center justify-center rounded-xl border-2 border-dashed border-line text-sm text-ink-3">
              No hay bloques. Agregá uno arriba.
            </div>
          )}
        </div>
      </Section>

      <Section
        title="Misión y Visión"
        desc="Bloques con título y texto centrados que aparecen al final de /sobre-nosotros. Creá las secciones que quieras (Misión, Visión…) y ordenálas como prefieras."
        action={
          <Button size="sm" variant="glass" icon={Plus} onClick={() => addMV({})}>
            Agregar sección
          </Button>
        }
      >
        <div className="space-y-3">
          {misionVision.map((entry, i) => (
            <MisionVisionEditor
              key={entry.id}
              entry={entry}
              index={i}
              count={misionVision.length}
              onUpdate={(partial) => updateMV(entry.id, partial)}
              onRemove={() => removeMV(entry.id)}
              onReorder={(dir) => reorderMV(entry.id, dir)}
            />
          ))}
          {misionVision.length === 0 && (
            <div className="flex min-h-[100px] items-center justify-center rounded-xl border-2 border-dashed border-line text-sm text-ink-3">
              No hay secciones. Agregá una arriba.
            </div>
          )}
        </div>
      </Section>
    </div>
  )
}

function FooterTab() {
  const footer = useSiteStore((s) => s.footer)
  const setFooter = useSiteStore((s) => s.setFooter)

  const setColumns = (columns) => setFooter({ columns })
  const updateCol = (ci, patch) => setColumns(footer.columns.map((c, i) => (i === ci ? { ...c, ...patch } : c)))
  const updateItem = (ci, ii, patch) => updateCol(ci, { items: footer.columns[ci].items.map((it, i) => (i === ii ? { ...it, ...patch } : it)) })
  const addItem = (ci) => updateCol(ci, { items: [...footer.columns[ci].items, { label: 'Nuevo', href: '#' }] })
  const removeItem = (ci, ii) => updateCol(ci, { items: footer.columns[ci].items.filter((_, i) => i !== ii) })

  return (
    <div className="space-y-6">
      <Section title="Textos generales">
        <div className="grid gap-4">
          <TextField label="Descripción" value={footer.tagline} onChange={(v) => setFooter({ tagline: v })} textarea />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Título del boletín" value={footer.newsletterTitle} onChange={(v) => setFooter({ newsletterTitle: v })} />
            <TextField label="Copyright" value={footer.copyright} onChange={(v) => setFooter({ copyright: v })} />
          </div>
        </div>
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        {footer.columns.map((col, ci) => (
          <Section
            key={ci}
            title={col.title || '—'}
            action={
              <Button size="sm" variant="glass" icon={Plus} onClick={() => addItem(ci)}>Enlace</Button>
            }
          >
            <TextField label="Título de la columna" value={col.title} onChange={(v) => updateCol(ci, { title: v })} className="mb-3" />
            <div className="space-y-2">
              {col.items.map((it, ii) => (
                <div key={ii} className="flex items-center gap-2">
                  <input className={inputCls} value={it.label} onChange={(e) => updateItem(ci, ii, { label: e.target.value })} placeholder="Texto" />
                  <input className={inputCls} value={it.href} onChange={(e) => updateItem(ci, ii, { href: e.target.value })} placeholder="/ruta o https://…" />
                  <button onClick={() => removeItem(ci, ii)} className="shrink-0 text-ink-3 transition-colors hover:text-neifert" aria-label="Borrar">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {col.items.length === 0 && <p className="text-sm text-ink-3">Sin enlaces.</p>}
            </div>
          </Section>
        ))}
      </div>
    </div>
  )
}

function RedesTab() {
  const socials = useSiteStore((s) => s.socials)
  const setSocials = useSiteStore((s) => s.setSocials)

  return (
    <div className="space-y-6">
      <Section title="Contacto" desc="Usado en botones de WhatsApp, mapa y footer.">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="WhatsApp (con código de país)" value={socials.whatsappPhone} onChange={(v) => setSocials({ whatsappPhone: v })} placeholder="543564562413" />
          <TextField label="Email" value={socials.email} onChange={(v) => setSocials({ email: v })} placeholder="email@ejemplo.com" />
          <TextField label="Teléfono" value={socials.phone} onChange={(v) => setSocials({ phone: v })} />
          <TextField label="Dirección" value={socials.address} onChange={(v) => setSocials({ address: v })} />
          <TextField label="Horarios" value={socials.hours} onChange={(v) => setSocials({ hours: v })} className="sm:col-span-2" />
        </div>
      </Section>

      <Section
        title="Información para el asistente"
        desc="Lo consulta el asistente con IA (Sofía) cuando un cliente pregunta por WhatsApp fuera de horario. Si lo dejás vacío, no responde sobre eso y deriva a una persona. La financiación, si la dejás vacía, se toma sola de los planes de la plantilla de Presupuestos (siempre al día); si escribís algo acá, tiene prioridad."
      >
        <div className="grid gap-4">
          <TextField
            label="Financiación"
            textarea
            value={socials.financing}
            onChange={(v) => setSocials({ financing: v })}
            placeholder="Vacío = se usan los planes de la plantilla de Presupuestos. Ej.: Financiamos hasta el 70% en 12, 24 o 36 cuotas con DNI y recibo de sueldo."
          />
          <TextField
            label="Toma de usados / permuta"
            textarea
            value={socials.tradeIn}
            onChange={(v) => setSocials({ tradeIn: v })}
            placeholder="Ej.: Tomamos tu usado como parte de pago; para cotizarlo hace falta marca, modelo, año y kilómetros."
          />
        </div>
      </Section>

      <Section title="Redes sociales" desc="Enlaces a perfiles. Se muestran en footer e Instagram.">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Instagram" value={socials.instagram} onChange={(v) => setSocials({ instagram: v })} placeholder="https://instagram.com/…" />
          <TextField label="Facebook" value={socials.facebook} onChange={(v) => setSocials({ facebook: v })} placeholder="https://facebook.com/…" />
          <TextField label="X / Twitter" value={socials.x} onChange={(v) => setSocials({ x: v })} placeholder="https://x.com/…" />
        </div>
      </Section>
    </div>
  )
}

export default function AdminContentPage() {
  const [tab, setTab] = useState('home')

  return (
    <section>
      <div className="mb-8 rounded-2xl border border-line bg-surface-solid p-6 shadow-xs">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-neifert">Gestión</p>
            <h1 className="mt-1 font-display text-3xl font-extrabold text-ink">Administración Contenido Web</h1>
            <p className="mt-1 text-sm text-ink-3">Guardá los cambios con el botón de abajo a la derecha.</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-1.5 border-t border-line pt-4">
          {TABS.map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all',
                  tab === t.id
                    ? 'bg-neifert text-white shadow-glow-red'
                    : 'text-ink-2 hover:bg-line hover:text-ink'
                )}
              >
                <Icon size={16} />
                {t.label}
              </button>
            )
          })}
        </div>
      </div>

      {tab === 'home' && <HomeTab />}
      {tab === 'sobre-nosotros' && <SobreNosotrosTab />}
      {tab === 'categorias' && <CatalogTab />}
      {tab === 'footer' && <FooterTab />}
      {tab === 'redes' && <RedesTab />}

      <ContentSaveBar />
    </section>
  )
}
