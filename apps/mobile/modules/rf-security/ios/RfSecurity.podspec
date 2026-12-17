require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'RfSecurity'
  s.version        = package['version']
  s.summary        = package['description'] || 'Hardware-backed Secure Enclave + Vision face engine for RFApp'
  s.description    = 'Secure Enclave EC P-256 signing with Face ID / Touch ID and on-device Vision PAD.'
  s.license        = 'MIT'
  s.author         = 'RFApp'
  s.homepage       = 'https://rfapp.local'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Security', 'LocalAuthentication', 'Vision', 'CoreML', 'CoreImage', 'DeviceCheck'

  s.source_files = '**/*.swift'
end
