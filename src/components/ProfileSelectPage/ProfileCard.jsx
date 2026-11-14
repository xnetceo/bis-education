import React from 'react'
import { Check } from 'lucide-react'

export default function ProfileCard({ profile, isSelected, onClick, isLoading }) {
  return (
    <button
      type="button"
      onClick={() => !isLoading && onClick(profile.key)}
      disabled={isLoading}
      className={`relative group flex flex-col items-center p-6 rounded-2xl transition-all duration-300 cursor-pointer border-2 ${
        isSelected
          ? 'border-accent-primary bg-accent-primary/10 shadow-lg shadow-accent-primary/20'
          : 'border-border-primary bg-bg-card hover:border-accent-primary/50 hover:bg-accent-primary/5 hover:shadow-xl hover:shadow-accent-primary/10 hover:-translate-y-1'
      } ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <div className={`w-16 h-16 rounded-xl flex items-center justify-center mb-4 text-2xl transition-transform duration-300 group-hover:scale-110 ${profile.bgColor}`}>
        {profile.icon({ className: 'w-8 h-8 text-accent-primary', strokeWidth: 2 })}
      </div>
      
      <h3 className="text-xl font-extrabold text-text-primary mb-1 text-center">{profile.title}</h3>
      <p className="text-sm text-text-muted mb-2 text-center">{profile.subtitle}</p>
      <p className="text-sm text-text-secondary mb-4 text-center line-clamp-2">{profile.desc}</p>
      
      <div className="w-full space-y-2 mb-4">
        {profile.features.map((feature, i) => (
          <div key={i} className="flex items-center gap-2 text-sm text-text-secondary">
            <Check className="w-4 h-4 text-accent-success flex-shrink-0" />
            <span>{feature}</span>
          </div>
        ))}
      </div>
      
      <div className={`w-full py-2.5 rounded-xl font-medium text-sm transition-all duration-300 text-center ${
        isSelected
          ? 'bg-accent-primary text-white shadow-md shadow-accent-primary/30'
          : 'bg-bg-input text-text-secondary group-hover:bg-accent-primary/20 group-hover:text-accent-primary'
      }`}>
        {isSelected ? 'Tanlandi' : 'Tanlash'}
      </div>
      
      <div className={`absolute inset-0 rounded-2xl transition-opacity duration-300 ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} bg-gradient-to-br from-accent-primary/10 via-transparent to-accent-secondary/10 pointer-events-none`} />
    </button>
  )
}
