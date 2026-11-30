Pod::Spec.new do |s|
  s.name           = 'NetworkKind'
  s.version        = '1.0.0'
  s.summary        = 'Whether the phone is on unmetered Wi-Fi'
  s.description    = 'Answers the one question photo sync asks before it moves a file.'
  s.license        = 'UNLICENSED'
  s.author         = 'Myto Moto'
  s.homepage       = 'https://myto.app'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
