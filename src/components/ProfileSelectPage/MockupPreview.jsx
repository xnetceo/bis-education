import React from 'react'
import { Smartphone, Monitor, Sparkles } from 'lucide-react'

export default function MockupPreview({ mockupUrl, title, subtitle }) {
  return (
    <div className="relative w-full max-w-sm mx-auto">
      <div className="relative aspect-[9/16] bg-bg-tertiary rounded-3xl border-2 border-border-primary shadow-2xl overflow-hidden group">
        {mockupUrl && (
          <img
            src={mockupUrl}
            alt={title}
            className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity duration-500"
            loading="lazy"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex flex-col justify-end p-6 z-10 text-white">
          <div className="w-12 h-12 rounded-xl bg-accent-primary/80 backdrop-blur-sm flex items-center justify-center mb-3">
            {title && title.includes('Student') ? <Smartphone className="w-6 h-6 text-white" /> : <Monitor className="w-6 h-6 text-white" />}
          </div>
          <h4 className="text-lg font-bold text-white mb-0.5">{title}</h4>
          <p className="text-xs text-white/80">{subtitle}</p>
        </div>
      </div>
    </div>
  )
}
